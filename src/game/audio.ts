/** Efectos de sonido chiptune sintetizados con WebAudio (sin ficheros). */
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
  cheer() { this.noise(1.8, 0.12, 1200, 0.4, 0, 0.25); this.noise(1.2, 0.06, 2400, 0.6, 0.2, 0.2); this.vibrate([40, 40, 40]); crowd.roar(1); }
  groan() { this.noise(1.0, 0.08, 500, 0.6, 0, 0.15); crowd.roar(0.4); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.14, 'square', 0.06, undefined, i * 0.11)); }
  beat() { this.tone(220, 0.05, 'square', 0.04); }

  vibrate(p: number | number[]) {
    if (this.vibration && navigator.vibrate) try { navigator.vibrate(p); } catch { /* ignore */ }
  }
}

export const sfx = new Sfx();

/**
 * Ambiente de estadio: murmullo continuo de la grada (ruido marrón filtrado con un oleaje lento)
 * que sube en las jugadas buenas. size: 0..1 según la gente que haya (el Ceferino es pequeño).
 */
class Crowd {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private lfo: OscillatorNode | null = null;
  private base = 0.25;
  /** Tamaño de grada pedido (si aún no había audio, arranca al desbloquearlo). */
  private wanted: number | null = null;

  start(size = 0.6) {
    this.wanted = size;
    try { this.play(size); } catch { this.src = null; this.gain = null; this.lfo = null; /* sin grada */ }
  }

  private play(size: number) {
    const ctx = sfx.audioCtx();
    if (!ctx || this.src || !sfx.enabled) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    // murmullo de fondo audible en el móvil (~-30 dB), por debajo de los efectos; el Ceferino, algo más flojo
    this.base = 0.2 + size * 0.2;
    const len = Math.floor(ctx.sampleRate * 3);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
      // fundido del final con el principio para que el bucle no haga clic
      const f = Math.floor(ctx.sampleRate * 0.05);
      for (let i = 0; i < f; i++) { const k = i / f; d[len - f + i] = d[len - f + i] * (1 - k) + d[i] * k; }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 0.5;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(this.base, ctx.currentTime + 1.5);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lg = ctx.createGain(); lg.gain.value = this.base * 0.35;
    lfo.connect(lg).connect(g.gain);
    src.connect(bp).connect(lp).connect(g).connect(ctx.destination);
    src.start(); lfo.start();
    this.src = src; this.gain = g; this.lfo = lfo;
  }

  /** La grada se viene arriba (k: 0..1). */
  roar(k = 1) {
    const ctx = sfx.audioCtx();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setTargetAtTime(this.base * (1 + 2.6 * k), t, 0.12);
    this.gain.gain.setTargetAtTime(this.base, t + 1.4 + k, 0.9);
  }

  /** Si el partido pidió la grada antes de haber audio, que suene ya. */
  resume() { if (this.wanted != null && !this.src) this.start(this.wanted); }

  stop() {
    this.wanted = null;
    const ctx = sfx.audioCtx();
    if (!ctx || !this.src) return;
    const src = this.src, lfo = this.lfo, g = this.gain!;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0.0001, t, 0.25);
    try { src.stop(t + 1.2); lfo?.stop(t + 1.2); } catch { /* ya parado */ }
    this.src = null; this.gain = null; this.lfo = null;
  }
}

export const crowd = new Crowd();
sfx.onUnlock = () => crowd.resume();
