/** Efectos de sonido chiptune sintetizados con WebAudio (sin ficheros). */
class Sfx {
  private ctx: AudioContext | null = null;
  enabled = true;
  vibration = true;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume();
  }

  /** Contexto de audio compartido (para la música). */
  audioCtx(): AudioContext | null { return this.ctx; }

  private tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.08, slideTo?: number, delay = 0) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol = 0.1, freq = 800, q = 1, delay = 0, attack = 0.005) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    const t0 = ctx.currentTime + delay;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t0);
  }

  whistle(long = false) {
    const d = long ? 0.7 : 0.28;
    this.tone(2600, d, 'sine', 0.06);
    this.tone(2750, d, 'sine', 0.03);
    if (long) { this.tone(2600, 0.25, 'sine', 0.06, undefined, 0.85); }
  }
  kick() { this.tone(160, 0.12, 'triangle', 0.25, 60); this.noise(0.06, 0.15, 400); }
  pass() { this.tone(660, 0.05, 'square', 0.04, 880); }
  tackle() { this.noise(0.18, 0.25, 220, 0.8); this.tone(90, 0.15, 'triangle', 0.2, 50); this.vibrate(35); }
  dodge() { this.tone(440, 0.08, 'square', 0.05, 990); }
  click() { this.tone(880, 0.03, 'square', 0.035); }
  good() { this.tone(523, 0.08, 'square', 0.05); this.tone(784, 0.12, 'square', 0.05, undefined, 0.08); }
  bad() { this.tone(300, 0.15, 'square', 0.05, 150); }
  cheer() { this.noise(1.8, 0.12, 1200, 0.4, 0, 0.25); this.noise(1.2, 0.06, 2400, 0.6, 0.2, 0.2); this.vibrate([40, 40, 40]); }
  groan() { this.noise(1.0, 0.08, 500, 0.6, 0, 0.15); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.14, 'square', 0.06, undefined, i * 0.11)); }
  beat() { this.tone(220, 0.05, 'square', 0.04); }

  vibrate(p: number | number[]) {
    if (this.vibration && navigator.vibrate) try { navigator.vibrate(p); } catch { /* ignore */ }
  }
}

export const sfx = new Sfx();
