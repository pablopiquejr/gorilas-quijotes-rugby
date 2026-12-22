/** Efectos de sonido chiptune sintetizados con WebAudio; la grada, con grabaciones reales (public/assets/audio). */
class Sfx {
  private ctx: AudioContext | null = null;
  enabled = true;
  vibration = true;
  /** Al desbloquear el audio (primer toque): arranca la grada si el partido ya la había pedido. */
  onUnlock: (() => void) | null = null;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try { if (AC) this.ctx = new AC(); } catch { this.ctx = null; /* sin audio: se juega en silencio */ }
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.ctx) this.onUnlock?.();
  }

  /** Contexto de audio compartido (para la música). */
  audioCtx(): AudioContext | null { return this.ctx; }

  /** Un fallo del audio (sin tarjeta de sonido, navegador raro) no puede parar el juego. */
  private tone(...a: Parameters<Sfx['playTone']>) { try { this.playTone(...a); } catch { /* sin sonido */ } }
  private noise(...a: Parameters<Sfx['playNoise']>) { try { this.playNoise(...a); } catch { /* sin sonido */ } }

  playTone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.08, slideTo?: number, delay = 0) {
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

  playNoise(dur: number, vol = 0.1, freq = 800, q = 1, delay = 0, attack = 0.005) {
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
  /** Ánimo: con la grada real, grita la gente; sin ella (cinemáticas, audio sin cargar), un soplido sintetizado. */
  cheer() {
    if (!crowd.roar(1)) { this.noise(1.8, 0.12, 1200, 0.4, 0, 0.25); this.noise(1.2, 0.06, 2400, 0.6, 0.2, 0.2); }
    this.vibrate([40, 40, 40]);
  }
  groan() { if (!crowd.live) this.noise(1.0, 0.08, 500, 0.6, 0, 0.15); crowd.roar(0.4); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.14, 'square', 0.06, undefined, i * 0.11)); }
  beat() { this.tone(220, 0.05, 'square', 0.04); }

  vibrate(p: number | number[]) {
    if (this.vibration && navigator.vibrate) try { navigator.vibrate(p); } catch { /* ignore */ }
  }
}

export const sfx = new Sfx();

/** Grada: de club (un grupo de aficionados animando) o de estadio (una selección fuera del Ceferino). */
export type CrowdKind = 'club' | 'stadium';

const AUDIO = `${import.meta.env.BASE_URL}assets/audio/`;
/** Grabaciones reales (CC0, ver assets/audio/CREDITOS.txt): el murmullo de fondo, en bucle, y el grito de los ensayos. */
const CROWD_FILES: Record<CrowdKind, { bed: string; shout: string }> = {
  club: { bed: 'grada-club.mp3', shout: 'grito-club.mp3' },
  stadium: { bed: 'grada-estadio.mp3', shout: 'grito-estadio.mp3' },
};

/**
 * Ambiente de la grada con grabaciones reales: el fondo suena en bucle (empieza en un punto al azar para que no se repita
 * igual cada vez) y sube en las jugadas buenas; en los ensayos y los palos entra el grito de la gente. size: 0..1 según
 * la gente que haya (el Ceferino es pequeño).
 */
class Crowd {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private base = 0.25;
  private kind: CrowdKind = 'club';
  /** Grada pedida (si aún no había audio o no se habían cargado las grabaciones, arranca en cuanto estén). */
  private wanted: { size: number; kind: CrowdKind } | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private ready = new Map<string, AudioBuffer>();
  /** Cuenta los arranques y paradas: una grabación que termina de cargar tarde no arranca una grada ya parada. */
  private gen = 0;
  private shoutAt = -10;

  start(size = 0.6, kind: CrowdKind = 'club') {
    this.wanted = { size, kind };
    try { this.play(size, kind); } catch { this.src = null; this.gain = null; /* sin grada */ }
  }

  /** Descarga y decodifica una grabación (una sola vez); null si el navegador no puede. */
  private load(ctx: AudioContext, file: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(file);
    if (!p) {
      p = fetch(AUDIO + file)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        // (la forma con callbacks también vale en los Safari antiguos)
        .then((ab) => new Promise<AudioBuffer | null>((res) => ctx.decodeAudioData(ab, res, () => res(null))))
        .then((b) => { if (b) this.ready.set(file, b); return b; })
        .catch(() => { this.buffers.delete(file); return null; });
      this.buffers.set(file, p);
    }
    return p;
  }

  private play(size: number, kind: CrowdKind) {
    const ctx = sfx.audioCtx();
    if (!ctx || this.src || !sfx.enabled) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const files = CROWD_FILES[kind];
    const bed = this.ready.get(files.bed);
    if (!bed) {
      const gen = this.gen;
      this.load(ctx, files.bed).then((b) => { if (b && gen === this.gen && this.wanted) this.start(this.wanted.size, this.wanted.kind); });
      return;
    }
    void this.load(ctx, files.shout);
    this.kind = kind;
    // murmullo de fondo audible en el móvil (~-30 dB), por debajo de los efectos; el Ceferino, algo más flojo y el
    // estadio, más lleno
    this.base = kind === 'stadium' ? 0.42 : 0.2 + size * 0.2;
    const src = ctx.createBufferSource();
    src.buffer = bed; src.loop = true;
    // (sin los bordes: el mp3 puede traer un silencio de relleno que haría un hueco en cada vuelta)
    src.loopStart = 0.03; src.loopEnd = bed.duration - 0.03;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(this.base, ctx.currentTime + 1.5);
    src.connect(g).connect(ctx.destination);
    src.start(0, 0.03 + Math.random() * (bed.duration - 0.1));
    this.src = src; this.gain = g;
  }

  /** La grada se viene arriba (k: 0..1). Con k alto (ensayo, palos) grita; devuelve si ha sonado el grito. */
  roar(k = 1): boolean {
    const ctx = sfx.audioCtx();
    if (!ctx || !this.gain) return false;
    const t = ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setTargetAtTime(this.base * (1 + 1.4 * k), t, 0.15);
    this.gain.gain.setTargetAtTime(this.base, t + 1.2 + k, 0.9);
    const shout = this.ready.get(CROWD_FILES[this.kind].shout);
    if (k < 0.8 || !shout || t - this.shoutAt < 2.5) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = shout;
      const g = ctx.createGain();
      g.gain.value = Math.min(1, this.base * 2.2 * k);
      src.connect(g).connect(ctx.destination);
      src.start();
      this.shoutAt = t;
      return true;
    } catch { return false; }
  }

  /** ¿Suena la grada de verdad? (si no, los efectos de ánimo ponen su ruido sintetizado) */
  get live() { return !!this.gain; }

  /** Si el partido pidió la grada antes de haber audio, que suene ya. */
  resume() { if (this.wanted != null && !this.src) this.start(this.wanted.size, this.wanted.kind); }

  stop() {
    this.wanted = null;
    this.gen++;
    const ctx = sfx.audioCtx();
    if (!ctx || !this.src) return;
    const src = this.src, g = this.gain!;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0.0001, t, 0.25);
    try { src.stop(t + 1.2); } catch { /* ya parado */ }
    this.src = null; this.gain = null;
  }
}

export const crowd = new Crowd();
sfx.onUnlock = () => crowd.resume();
