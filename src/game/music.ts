import { sfx } from './audio';

/**
 * Música de menús estilo 8 bits (composición original), sintetizada con WebAudio:
 * melodía en onda de pulso al 25 %, bajo en triangular y batería de ruido. Bucle de 16 compases.
 */
const BPM = 138;
const STEP = 60 / BPM / 4; // semicorchea
const BAR = 16;

const SEMI: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = (n: string) => { const m = /^([A-G]#?)(\d)$/.exec(n)!; return 12 * (Number(m[2]) + 1) + SEMI[m[1]]; };
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// Melodía por compás en corcheas: nota, '-' alarga la anterior, '.' silencio.
const LEAD = [
  'E5 G5 C6 - G5 E5 G5 -', 'A5 - G5 E5 C5 - E5 -', 'F5 A5 C6 - A5 F5 A5 -', 'B5 - A5 G5 D5 - G5 -',
  'E5 G5 C6 - D6 C6 B5 C6', 'A5 - E5 - A5 B5 C6 -', 'C6 - A5 F5 G5 A5 G5 F5', 'D5 - G5 - B5 - D6 -',
  'A5 - - C6 A5 - F5 -', 'B5 - - D6 B5 - G5 -', 'G5 - B5 - E6 - D6 -', 'C6 - B5 A5 E5 - A5 -',
  'F5 G5 A5 C6 F6 - E6 D6', 'D6 - C6 B5 G5 - B5 D6', 'C6 - G5 - E5 - G5 -', 'B4 D5 G5 B5 D6 - . .',
];
const ROOTS = ['C3', 'A2', 'F2', 'G2', 'C3', 'A2', 'F2', 'G2', 'F2', 'G2', 'E2', 'A2', 'F2', 'G2', 'C3', 'G2'];

interface Note { step: number; midi: number; len: number }
const leadNotes: Note[] = [];
LEAD.forEach((bar, b) => {
  const toks = bar.split(' ');
  toks.forEach((t, i) => {
    const step = b * BAR + i * 2;
    if (t === '-') { const last = leadNotes[leadNotes.length - 1]; if (last) last.len += 2; return; }
    if (t === '.') return;
    leadNotes.push({ step, midi: midi(t), len: 2 });
  });
});
const TOTAL = LEAD.length * BAR;
const leadAt = new Map(leadNotes.map((n) => [n.step, n]));

class Music {
  private timer: number | null = null;
  private step = 0;
  private nextT = 0;
  private out: GainNode | null = null;
  private pulse: PeriodicWave | null = null;
  private noiseBuf: AudioBuffer | null = null;
  playing = false;

  start() {
    const ctx = sfx.audioCtx();
    if (!ctx || this.playing) return;
    this.playing = true;
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 0.6);
    this.out.connect(ctx.destination);
    if (!this.pulse) {
      // onda de pulso al 25 % (sonido típico de consola de 8 bits)
      const N = 32, re = new Float32Array(N), im = new Float32Array(N);
      for (let k = 1; k < N; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25);
      this.pulse = ctx.createPeriodicWave(re, im);
    }
    if (!this.noiseBuf) {
      this.noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    this.step = 0;
    this.nextT = ctx.currentTime + 0.12;
    this.timer = window.setInterval(() => this.tick(), 30);
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    const ctx = sfx.audioCtx(), out = this.out;
    this.out = null;
    if (ctx && out) {
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
      out.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      setTimeout(() => out.disconnect(), 500);
    }
  }

  private tick() {
    const ctx = sfx.audioCtx();
    if (!ctx || !this.out) return;
    // si el contexto estuvo parado, no intentes recuperar notas atrasadas
    if (this.nextT < ctx.currentTime - 0.2) this.nextT = ctx.currentTime + 0.05;
    while (this.nextT < ctx.currentTime + 0.18) {
      this.schedule(this.step, this.nextT);
      this.nextT += STEP;
      this.step = (this.step + 1) % TOTAL;
    }
  }

  private osc(type: OscillatorType | 'pulse', f: number, t: number, dur: number, vol: number) {
    const ctx = sfx.audioCtx()!;
    const o = ctx.createOscillator();
    if (type === 'pulse' && this.pulse) o.setPeriodicWave(this.pulse); else o.type = type === 'pulse' ? 'square' : type;
    o.frequency.setValueAtTime(f, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hit(t: number, dur: number, vol: number, freq: number, type: BiquadFilterType = 'highpass') {
    const ctx = sfx.audioCtx()!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private schedule(step: number, t: number) {
    const bar = Math.floor(step / BAR), s = step % BAR;
    // melodía
    const n = leadAt.get(step);
    if (n) this.osc('pulse', hz(n.midi), t, n.len * STEP * 0.95, 0.05);
    // eco suave una octava abajo en la parte B
    if (n && bar >= 8) this.osc('square', hz(n.midi - 12), t + STEP, n.len * STEP * 0.8, 0.012);
    // bajo: corcheas saltando de octava
    if (s % 2 === 0) {
      const root = midi(ROOTS[bar]) + ((s / 2) % 2 ? 12 : 0);
      this.osc('triangle', hz(root), t, STEP * 1.8, 0.16);
    }
    // arpegio de acompañamiento (tríada del compás) a semicorcheas, muy bajo
    const r = midi(ROOTS[bar]) + 24;
    const minor = ['A2', 'E2'].includes(ROOTS[bar]);
    const arp = [0, minor ? 3 : 4, 7, 12][s % 4];
    this.osc('pulse', hz(r + arp), t, STEP * 0.6, 0.014);
    // batería
    if (s === 0 || s === 8 || (s === 10 && bar % 2 === 1)) {
      // bombo: barrido de triangular hacia abajo
      const ctx = sfx.audioCtx()!;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(0.35, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(this.out!);
      o.start(t); o.stop(t + 0.16);
    }
    if (s === 4 || s === 12) this.hit(t, 0.12, 0.09, 1500, 'bandpass');
    if (s % 2 === 0) this.hit(t, 0.03, 0.035, 7000);
    if (bar % 4 === 3 && s >= 12) this.hit(t, 0.06, 0.05, 2500, 'bandpass'); // redoble al final de frase
  }
}

export const music = new Music();
