import { FONT, HUD_H, PLAY_H, VIEW_H, VIEW_W } from './constants';
import type { Ball, Ent, EntState } from './entities';
import type { Match, Mode } from './Match';
import { displayName } from '../data/positions';
import { sfx } from './audio';
import { clamp, lerp } from './rng';
import { text, textOutline } from './render/draw';

/** Fotogramas por segundo de juego que se guardan (al repetirlos se interpola entre ellos). */
const FPS = 30;
/** Lo más largo que se guarda y que se repite de una jugada (s de juego). */
const KEEP = 18, MAX = 13;
/** Si la fase del ensayo es más corta, se enseña también lo de antes. */
const MIN = 8;
/** Lo que sigue tras posar el balón. */
const TAIL = 1.2;
/** Ritmo: de cerca, el del juego (nunca más lento); en el plano general, algo más vivo; en los rucks, al doble. */
const SPEED = { near: 1, wide: 1.2, ruck: 2 };
/** Plano corto: aumento y lo que tarda en acercarse y en alejarse (s). */
const ZOOM = 2, EASE = 0.28;
/** De cerca, desde un poco antes de posar hasta el final. */
const TRY_LEAD = 1.1;
/** Momentos especiales que se ven de cerca, además del ensayo (como mucho; uno de cada), y hueco entre dos que ya no compensa alejarse. */
const SHOTS = 3, JOIN = 0.9;

/** Lo que se ve de cerca en la repetición: importancia, desde cuándo y hasta cuándo (s alrededor del momento) y su rótulo. */
const MOMENTS = {
  linea: { w: 3, pre: 0.7, post: 0.9, label: '¡ROMPE LA LÍNEA!' },
  patada: { w: 3, pre: 0.7, post: 0.5, label: '¡AL PIE!' },
  pase: { w: 2, pre: 0.4, post: 0.9, label: '¡QUÉ PASE!' },
  recoge: { w: 2, pre: 0.6, post: 0.6, label: '¡LA RECUPERA!' },
  placaje: { w: 2, pre: 0.5, post: 0.7, label: '¡PLACAJE ROTO!' },
  finta: { w: 1, pre: 0.4, post: 0.6, label: '¡FINTA!' },
};
export type Moment = keyof typeof MOMENTS;
interface Shot { a: number; b: number; label: string }
/** Jugada para repetir: los fotogramas, cuándo se posa y lo que se ve de cerca. */
interface Clip { snaps: Snap[]; tryT: number; shots: Shot[] }

interface Pose { x: number; y: number; z: number; vx: number; vy: number; anim: number; facing: 1 | -1; state: EntState }
interface Snap { t: number; ruck: boolean; ents: Pose[]; ball: { x: number; y: number; z: number; state: Ball['state']; holder: number } }

const pose = (e: Ent): Pose => ({ x: e.x, y: e.y, z: e.z, vx: e.vx, vy: e.vy, anim: e.anim, facing: e.facing, state: e.state });

/** Va guardando dónde está cada uno mientras se juega, para poder repetir la jugada de un ensayo. */
export class Recorder {
  private snaps: Snap[] = [];
  private t = 0;
  private mode: Mode | null = null;
  /** Cuándo ha salido el balón en cada fase. */
  private phases: number[] = [];
  private marks: { t: number; kind: Moment }[] = [];
  private tryT: number | null = null;

  /** Cada posesión empieza de cero: la repetición no salta de un sitio a otro. */
  clear() { this.snaps = []; this.phases = []; this.marks = []; this.mode = null; this.tryT = null; }

  record(m: Match, dt: number) {
    // con el menú de jugadas abierto el juego está parado: no se guarda la espera
    if (m.mode.menuOpen?.()) return;
    if (this.tryT !== null && this.t > this.tryT + TAIL) return;
    this.t += dt;
    if (m.mode !== this.mode) { this.mode = m.mode; this.phases.push(this.t); }
    const last = this.snaps[this.snaps.length - 1];
    if (last && this.t - last.t < 1 / FPS - 1e-6) return;
    const b = m.ball;
    this.snaps.push({ t: this.t, ruck: !!m.mode.inRuck?.(), ents: m.all.map(pose), ball: { x: b.x, y: b.y, z: b.z, state: b.state, holder: b.holder ? m.all.indexOf(b.holder) : -1 } });
    while (this.snaps.length && this.snaps[0].t < this.t - KEEP) this.snaps.shift();
  }

  markTry() { this.tryT = this.t; }

  /** Apunta un momento especial, que ha pasado hace `ago` segundos. */
  mark(kind: Moment, ago = 0) { this.marks.push({ t: this.t - ago, kind }); }

  /** La jugada del ensayo, o null si no hay nada que enseñar. */
  take(): Clip | null {
    const tryT = this.tryT;
    if (tryT === null) return null;
    const lo = tryT - MAX;
    // empieza al salir el balón de una fase: la que deje MIN segundos o la del primer gran momento de la posesión
    const first = this.marks.find((k) => k.t > lo + 1 && MOMENTS[k.kind].w === 3)?.t ?? tryT;
    const want = Math.min(tryT - MIN, first - 1.2);
    const from = Math.max(lo, (this.phases.filter((p) => p <= want).pop() ?? want) - 0.3);
    const snaps = this.snaps.filter((s) => s.t >= from);
    const shots = this.shots(from, tryT);
    this.clear();
    return snaps.length > FPS ? { snaps, tryT, shots } : null;
  }

  /** Planos cortos: los momentos más importantes (el último de cada clase) y el ensayo. Los que casi se tocan van seguidos. */
  private shots(from: number, tryT: number): Shot[] {
    const last = new Map(this.marks.filter((k) => k.t > from + 0.3 && k.t <= tryT).map((k) => [k.kind, k.t]));
    const best = [...last].sort((p, q) => MOMENTS[q[0]].w - MOMENTS[p[0]].w || q[1] - p[1]).slice(0, SHOTS)
      .map(([kind, t]) => ({ a: t - MOMENTS[kind].pre, b: t + MOMENTS[kind].post, label: MOMENTS[kind].label }));
    const out: Shot[] = [...best.sort((p, q) => p.a - q.a), { a: tryT - TRY_LEAD, b: Infinity, label: '' }];
    for (let i = 1; i < out.length; i++) if (out[i].a - out[i - 1].b < JOIN) out[i - 1].b = Math.max(out[i - 1].b, out[i].a);
    return out;
  }
}

/** Repetición del ensayo: la jugada entera, con sus mejores momentos y el ensayo de cerca. Se salta tocando la pantalla. */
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

  constructor(private m: Match, private clip: Clip, private scorer: Ent, private done: () => void) {
    this.t = clip.snaps[0].t;
    this.end = clip.snaps[clip.snaps.length - 1].t;
    this.live = m.all.map(pose);
    const b = m.ball;
    this.liveBall = { x: b.x, y: b.y, z: b.z, state: b.state, holder: b.holder };
    this.apply();
  }

  /** Lo cerca que está el plano: 0 = general, 1 = de cerca. */
  private get near() {
    const ease = (v: number) => { const u = clamp(v, 0, 1); return u * u * (3 - 2 * u); };
    return Math.max(0, ...this.clip.shots.map((s) => Math.min(ease((this.t - s.a) / EASE + 1), ease((s.b - this.t) / EASE + 1))));
  }

  /** Aumento del campo y punto de la pantalla en el que se centra (null = plano general). */
  zoom(): { k: number; x: number; y: number } | null {
    const n = this.near;
    if (n <= 0) return null;
    const k = 1 + (ZOOM - 1) * n;
    const s = this.m.toScreen(this.m.ball.x, this.m.ball.y);
    const hw = VIEW_W / k / 2, hh = PLAY_H / k / 2;
    return { k, x: clamp(s.sx, hw, VIEW_W - hw), y: clamp(s.sy - 12, HUD_H + hh, HUD_H + PLAY_H - hh) };
  }

  focus() { const b = this.m.ball; return { x: b.x, y: b.y, lead: 50 * (1 - this.near) }; }
  hudRight() { return 'REPETICIÓN'; }

  /** Match ya trae el ritmo del juego en dt: la repetición va a esa velocidad. */
  update(dt: number) {
    if (this.closed) return;
    this.real += dt;
    const before = this.t;
    this.t += dt * (this.near > 0 ? SPEED.near : this.clip.snaps[this.i].ruck ? SPEED.ruck : SPEED.wide);
    this.apply();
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
    // qué se está viendo de cerca
    const shot = [...this.clip.shots].reverse().find((q) => this.t >= q.a && this.t < q.b);
    if (shot?.label) textOutline(ctx, shot.label, VIEW_W / 2, y + 20, '#FFD54F');
    const s = 'TOCA PARA SALTAR';
    ctx.font = FONT;
    const sw = Math.ceil(ctx.measureText(s).width) + 10;
    ctx.fillStyle = 'rgba(5,5,5,0.75)'; ctx.fillRect(VIEW_W - sw - 4, VIEW_H - 16, sw, 13);
    text(ctx, s, VIEW_W - 9, VIEW_H - 13, on ? '#FFFFFF' : '#BBBBBB', 'right');
  }
}
