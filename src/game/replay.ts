import { FONT, HUD_H, PLAY_H, VIEW_H, VIEW_W } from './constants';
import type { Ball, Ent, EntState } from './entities';
import type { Match, Mode } from './Match';
import { displayName } from '../data/positions';
import { sfx } from './audio';
import { clamp, lerp } from './rng';
import { text } from './render/draw';

/** Fotogramas por segundo de juego que se guardan (al repetirlos se interpola entre ellos). */
const FPS = 30;
/** Lo más largo que se guarda y que se repite de una jugada (s de juego). */
const KEEP = 14, MAX = 9;
/** Si la fase del ensayo es muy corta, se enseña también lo de justo antes. */
const MIN = 4.5;
/** Lo que sigue tras posar el balón. */
const TAIL = 0.7;
/** Cámara lenta de cerca: los últimos instantes antes de posar. */
const SLOW_LEAD = 0.9, SLOW = 0.4;
const ZOOM = 2;

interface Pose { x: number; y: number; z: number; vx: number; vy: number; anim: number; facing: 1 | -1; state: EntState }
interface Snap { t: number; ents: Pose[]; ball: { x: number; y: number; z: number; state: Ball['state']; holder: number } }

const pose = (e: Ent): Pose => ({ x: e.x, y: e.y, z: e.z, vx: e.vx, vy: e.vy, anim: e.anim, facing: e.facing, state: e.state });

/** Va guardando dónde está cada uno mientras se juega, para poder repetir la jugada de un ensayo. */
export class Recorder {
  private snaps: Snap[] = [];
  private t = 0;
  private mode: Mode | null = null;
  private phaseT = 0;
  private tryT: number | null = null;

  /** Cada posesión empieza de cero: la repetición no salta de un sitio a otro. */
  clear() { this.snaps = []; this.mode = null; this.tryT = null; }

  record(m: Match, dt: number) {
    // con el menú de jugadas abierto el juego está parado: no se guarda la espera
    if (m.mode.menuOpen?.()) return;
    if (this.tryT !== null && this.t > this.tryT + TAIL) return;
    this.t += dt;
    if (m.mode !== this.mode) { this.mode = m.mode; this.phaseT = this.t; }
    const last = this.snaps[this.snaps.length - 1];
    if (last && this.t - last.t < 1 / FPS - 1e-6) return;
    const b = m.ball;
    this.snaps.push({ t: this.t, ents: m.all.map(pose), ball: { x: b.x, y: b.y, z: b.z, state: b.state, holder: b.holder ? m.all.indexOf(b.holder) : -1 } });
    while (this.snaps.length && this.snaps[0].t < this.t - KEEP) this.snaps.shift();
  }

  markTry() { this.tryT = this.t; }

  /** La jugada del ensayo (desde que sale el balón), o null si no hay nada que enseñar. */
  take(): { snaps: Snap[]; tryT: number } | null {
    const tryT = this.tryT;
    if (tryT === null) return null;
    const from = Math.max(tryT - MAX, Math.min(this.phaseT - 0.3, tryT - MIN));
    const snaps = this.snaps.filter((s) => s.t >= from);
    this.clear();
    return snaps.length > FPS ? { snaps, tryT } : null;
  }
}

/** Repetición del ensayo: la jugada entera y, al posar, de cerca y a cámara lenta. Se salta tocando la pantalla. */
export class ReplayMode implements Mode {
  name = 'REPLAY';
  clockRunning = false;
  showField = true;
  private t: number;
  private i = 0;
  private real = 0;
  private closed = false;
  private end: number;
  private live: Pose[];
  private liveBall: { x: number; y: number; z: number; state: Ball['state']; holder: Ent | null };

  constructor(private m: Match, private clip: { snaps: Snap[]; tryT: number }, private scorer: Ent, private done: () => void) {
    this.t = clip.snaps[0].t;
    this.end = clip.snaps[clip.snaps.length - 1].t;
    this.live = m.all.map(pose);
    const b = m.ball;
    this.liveBall = { x: b.x, y: b.y, z: b.z, state: b.state, holder: b.holder };
    this.apply();
  }

  private get slow() { return this.t >= this.clip.tryT - SLOW_LEAD; }

  /** Aumento del campo y punto de la pantalla en el que se centra (null = plano normal). */
  zoom(): { k: number; x: number; y: number } | null {
    if (!this.slow) return null;
    const s = this.m.toScreen(this.m.ball.x, this.m.ball.y);
    const hw = VIEW_W / ZOOM / 2, hh = PLAY_H / ZOOM / 2;
    return { k: ZOOM, x: Math.round(clamp(s.sx, hw, VIEW_W - hw)), y: Math.round(clamp(s.sy - 12, HUD_H + hh, HUD_H + PLAY_H - hh)) };
  }

  focus() { const b = this.m.ball; return { x: b.x, y: b.y, lead: this.slow ? 0 : 50 }; }
  hudRight() { return 'REPETICIÓN'; }

  /** Match ya trae el ritmo del juego en dt: la repetición va a esa velocidad. */
  update(dt: number) {
    if (this.closed) return;
    this.real += dt;
    const was = this.slow;
    const before = this.t;
    this.t += dt * (this.slow ? SLOW : 1.15);
    this.apply();
    if (!was && this.slow) this.m.flash = 0.18;
    if (before < this.clip.tryT && this.t >= this.clip.tryT) sfx.cheer();
    if (this.t >= this.end) this.close();
  }

  private apply() {
    const { snaps } = this.clip;
    while (this.i < snaps.length - 2 && snaps[this.i + 1].t <= this.t) this.i++;
    const a = snaps[this.i], b = snaps[Math.min(this.i + 1, snaps.length - 1)];
    const k = b.t > a.t ? clamp((this.t - a.t) / (b.t - a.t), 0, 1) : 0;
    const m = this.m;
    // de un fotograma a otro nadie salta más de un par de metros: si pasa, es un corte y no se interpola
    const mid = (p: number, q: number) => (Math.abs(p - q) > 2.5 ? q : lerp(p, q, k));
    m.all.forEach((e, n) => {
      const p = a.ents[n], q = b.ents[n];
      if (this.gone(e)) return;
      Object.assign(e, p);
      e.x = mid(p.x, q.x); e.y = mid(p.y, q.y); e.z = mid(p.z, q.z); e.anim = lerp(p.anim, q.anim, k);
    });
    const ball = m.ball;
    ball.state = a.ball.state;
    ball.holder = a.ball.holder >= 0 ? m.all[a.ball.holder] : null;
    ball.x = mid(a.ball.x, b.ball.x); ball.y = mid(a.ball.y, b.ball.y); ball.z = mid(a.ball.z, b.ball.z);
  }

  /** Pollo expulsado en plena repetición: ya no vuelve. */
  private gone(e: Ent) { return e === this.m.polloEnt && this.m.polloGone && e.state === 'out'; }

  private close() {
    if (this.closed) return;
    this.closed = true;
    const m = this.m;
    m.all.forEach((e, n) => { if (!this.gone(e)) Object.assign(e, this.live[n]); });
    Object.assign(m.ball, this.liveBall);
    this.done();
  }

  private skip() { if (this.real > 0.25) { sfx.click(); this.close(); } }
  pointerDown() { this.skip(); }
  key(code: string, down: boolean) { if (down && (code === 'Space' || code === 'Enter')) this.skip(); }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const on = Math.floor(this.m.t * 2.5) % 2 === 0;
    ctx.font = FONT;
    const label = `REPETICIÓN · ENSAYO DE ${displayName(this.scorer.p).toUpperCase()}`;
    const w = Math.ceil(ctx.measureText(label).width) + 22, x = Math.round(VIEW_W / 2 - w / 2), y = HUD_H + 6;
    ctx.fillStyle = 'rgba(5,5,5,0.85)'; ctx.fillRect(x, y, w, 14);
    ctx.fillStyle = '#FF4FA3'; ctx.fillRect(x, y + 13, w, 1);
    ctx.fillStyle = on ? '#FF3B3B' : '#5A1A1A'; ctx.fillRect(x + 6, y + 4, 6, 6);
    text(ctx, label, x + 16, y + 3, '#FFFFFF');
    const s = 'TOCA PARA SALTAR';
    const sw = Math.ceil(ctx.measureText(s).width) + 10;
    ctx.fillStyle = 'rgba(5,5,5,0.75)'; ctx.fillRect(VIEW_W - sw - 4, VIEW_H - 16, sw, 13);
    text(ctx, s, VIEW_W - 9, VIEW_H - 13, on ? '#FFFFFF' : '#BBBBBB', 'right');
  }
}
