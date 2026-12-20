import type { Kit, Player } from '../data/types';
import { makeSprite, spriteKey, type SpriteSet } from './render/sprites';
import { clamp } from './rng';

export type EntState = 'idle' | 'run' | 'down' | 'stunned' | 'bound' | 'cheer' | 'out';

export class Ent {
  p: Player;
  team: 0 | 1;
  pos: number; // 1..15
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0;
  tx = 0; ty = 0;
  state: EntState = 'idle';
  timer = 0;
  anim = 0;
  facing: 1 | -1 = 1;
  sprite: SpriteSet;
  maxSpeed: number;
  speedMul = 1;
  /** Metros corridos con el balón sin descansar (cansancio de una carrera larga). */
  runM = 0;
  /** Multiplicador del aguante por el tiempo (el calor ahoga antes). */
  breathMul = 1;
  // IA / formación
  offX = 0; offY = 0;
  mark: Ent | null = null;
  offsideHold = 0;
  touched = new Set<number>();
  headgear: boolean;

  constructor(p: Player, team: 0 | 1, pos: number, kit: Kit, headgear: boolean) {
    this.p = p; this.team = team; this.pos = pos;
    this.headgear = headgear;
    this.sprite = makeSprite(spriteKey(p.id, kit, headgear), p.appearance, kit, headgear);
    this.maxSpeed = 4.6 + p.attributes.speed * 0.36; // m/s
    this.facing = team === 0 ? 1 : -1;
  }

  get attr() { return this.p.attributes; }
  /** Metros que aguanta a tope antes de empezar a frenarse, según su Resistencia. */
  get runFresh() { return (10 + this.p.attributes.stamina * 3) * this.breathMul; }
  /**
   * Multiplicador de velocidad por carrera larga: con poca Resistencia se frena antes, más deprisa
   * y hasta más abajo; con mucha apenas lo nota.
   */
  get runMul() {
    const st = this.p.attributes.stamina;
    const over = this.runM - this.runFresh;
    if (over <= 0) return 1;
    return Math.max(0.5 + st * 0.03, 1 - over * (11 - st) * 0.004);
  }
  get canAct() { return this.state !== 'down' && this.state !== 'stunned' && this.state !== 'out'; }

  dist(x: number, y: number) { return Math.hypot(this.x - x, this.y - y); }

  /** Steering simple con aceleración y frenada de llegada. */
  moveTo(tx: number, ty: number, speed: number, dt: number, accel = 14) {
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    let dvx = 0, dvy = 0;
    if (d > 0.05) {
      const s = Math.min(speed, d * 3.2);
      dvx = (dx / d) * s; dvy = (dy / d) * s;
    }
    this.steer(dvx, dvy, dt, accel);
  }

  steer(dvx: number, dvy: number, dt: number, accel = 14) {
    const ax = dvx - this.vx, ay = dvy - this.vy;
    const a = Math.hypot(ax, ay);
    const max = accel * dt;
    if (a > max) { this.vx += (ax / a) * max; this.vy += (ay / a) * max; } else { this.vx = dvx; this.vy = dvy; }
  }

  integrate(dt: number) {
    if (this.state === 'down' || this.state === 'stunned' || this.state === 'bound') {
      this.vx *= Math.max(0, 1 - dt * 8); this.vy *= Math.max(0, 1 - dt * 8);
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.y = clamp(this.y, -6, 76);
    const sp = Math.hypot(this.vx, this.vy);
    this.anim += dt * (0.5 + sp * 0.9);
    if (Math.abs(this.vx) > 0.4) this.facing = this.vx > 0 ? 1 : -1;
    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0 && (this.state === 'down' || this.state === 'stunned' || this.state === 'bound' || this.state === 'cheer')) this.state = 'run';
    }
    if (this.offsideHold > 0) this.offsideHold -= dt;
  }

  frame(): number {
    if (this.state === 'down' || this.state === 'stunned') return 3;
    if (this.state === 'cheer') return Math.floor(this.anim * 2) % 2 ? 5 : 0;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp < 0.5) return 0;
    return Math.floor(this.anim * 1.6) % 2 ? 1 : 2;
  }
}

export interface PassFlight { from: Ent; to: Ent; t: number; dur: number; sx: number; sy: number; forward: boolean; intercepted?: Ent | null; toBase?: boolean }

export class Ball {
  x = 50; y = 35; z = 0;
  vx = 0; vy = 0; vz = 0;
  holder: Ent | null = null;
  state: 'held' | 'pass' | 'air' | 'loose' | 'dead' = 'held';
  pass: PassFlight | null = null;
  bounces = 0;
  spin = 0;
  kickedBy: Ent | null = null;
  airTime = 0;
  crossedPosts = false;

  follow() {
    if (this.holder && this.state === 'held') {
      const h = this.holder;
      this.x = h.x + h.facing * 0.25; this.y = h.y + 0.15; this.z = h.state === 'down' ? 0.1 : 0.9;
    }
  }
}

/** Tripleta de delanteros: la punta recibe; el de dentro y el de fuera van a sus hombros. */
export interface Pod { tip: Ent; inside: Ent | null; outside: Ent | null; out: 1 | -1 }

export interface Formation { targets: Map<Ent, { x: number; y: number }>; marks: Map<Ent, Ent>; bound: Ent[]; side: 1 | -1; pods: Pod[] }

export type SetKind = 'ruck' | 'scrum' | 'lineout' | 'restart' | 'tap';

/**
 * Coloca a ambos equipos para una nueva fase.
 * dir: sentido de ataque del equipo atacante (+1 hacia x creciente).
 * En juego abierto el ataque se ordena en dos tripletas de delanteros (la primera en el lado abierto,
 * con el apertura en su sombra) y una línea de tres cuartos plana hasta la banda.
 */
export function formation(att: Ent[], def: Ent[], bx: number, by: number, dir: 1 | -1, kind: SetKind, prefSide?: 1 | -1): Formation {
  const targets = new Map<Ent, { x: number; y: number }>();
  // Lado abierto: el más ancho, salvo que el de la fase anterior aún tenga sitio (la línea no cruza el campo)
  let s: 1 | -1 = by <= 35 ? 1 : -1;
  if (prefSide && (prefSide > 0 ? 68 - by : by - 2) >= 24) s = prefSide;
  const openWing = s * dir > 0 ? 14 : 11;
  const blindWing = openWing === 14 ? 11 : 14;
  const setPiece = kind === 'scrum' || kind === 'lineout';
  const deep = kind === 'scrum' ? -1.5 : kind === 'lineout' ? -2 : 0;
  // Anchura disponible hasta cada banda: la línea de tres cuartos cubre todo el lado abierto
  const openW = s > 0 ? 68 - by : by - 2;
  const blindW = s > 0 ? by - 2 : 68 - by;
  const rel: Record<number, [number, number]> = {};
  const pods: Pod[] = [];

  if (setPiece) {
    // tres cuartos planos detrás de la fase estática
    Object.assign(rel, {
      9: [-1.1, 0],
      10: [-3.6 + deep, Math.max(6, openW * 0.2) * s],
      12: [-4.4 + deep, openW * 0.42 * s],
      13: [-5.2 + deep, openW * 0.64 * s],
      [openWing]: [-5.8 + deep, openW * 0.94 * s],
      15: [-10 + deep, openW * 0.52 * s],
      [blindWing]: blindW >= 9 ? [-5 + deep, -Math.min(blindW * 0.85, 24) * s] : [-9 + deep, openW * 0.8 * s],
    });
    if (kind === 'scrum') {
      Object.assign(rel, { 1: [-0.6, -1], 2: [-0.6, 0], 3: [-0.6, 1], 4: [-1.6, -0.5], 5: [-1.6, 0.5], 6: [-1.8, -1.4], 7: [-1.8, 1.4], 8: [-2.6, 0], 9: [-3.2, 0.8 * s] });
    } else {
      const ts = by < 35 ? -1 : 1; // hacia la banda
      Object.assign(rel, { 2: [-1.2, ts * 6], 1: [-0.4, -ts * 3], 3: [-0.4, -ts * 0.5], 4: [-0.4, ts * 1], 5: [-0.4, ts * 2.4], 6: [-0.4, -ts * 1.8], 7: [-0.4, ts * 3.8], 8: [-0.4, -ts * 4.4], 9: [-2.2, -ts * 1.5] });
    }
    for (const e of att) {
      const r = rel[e.pos] || [-4, 0];
      targets.set(e, { x: clamp(bx + r[0] * dir, -9.5, 109.5), y: clamp(by + r[1], 1, 69) });
    }
  } else {
    // --- Juego abierto: dos tripletas y línea plana
    const podALat = Math.min(7, Math.max(5, openW * 0.22));
    const blindPod = blindW >= 12;
    const podBLat = blindPod ? -Math.min(6.5, blindW * 0.5) : podALat + 8.5; // en lateral relativo al lado abierto
    const lat12 = Math.min(openW * 0.78, Math.max(podALat + 8, blindPod ? 0 : podBLat + 7.5, openW * 0.45));
    const lat13 = Math.min(openW * 0.88, Math.max(lat12 + 7, openW * 0.68));
    const latW = openW * 0.95;
    const fwd = att.filter((e) => e.pos <= 8 && e.state !== 'out');
    const ready = fwd.filter((e) => e.canAct);
    const used = new Set<Ent>();
    const take = (prefs: number[]): Ent | null => {
      for (const n of prefs) { const e = ready.find((x) => x.pos === n && !used.has(x)); if (e) { used.add(e); return e; } }
      const e = ready.find((x) => !used.has(x));
      if (e) used.add(e);
      return e || null;
    };
    // los pilares se quedan junto al ruck (o lo limpian)
    const guards = kind === 'ruck' ? [take([1]), take([3])] : [];
    const mkPod = (lat: number, dep: number, tipP: number[], inP: number[], outP: number[]) => {
      const tip = take(tipP);
      if (!tip) return;
      const out: 1 | -1 = lat * s >= 0 ? s : (-s as 1 | -1);
      const inside = take(inP), outside = take(outP);
      const tx = bx + dep * dir, ty = clamp(by + lat * s, 2, 68);
      targets.set(tip, { x: tx, y: ty });
      if (inside) targets.set(inside, { x: tx - 0.9 * dir, y: clamp(ty - out * 1.4, 1, 69) });
      if (outside) targets.set(outside, { x: tx - 0.9 * dir, y: clamp(ty + out * 1.4, 1, 69) });
      pods.push({ tip, inside, outside, out });
    };
    mkPod(podALat, -2.2, [4, 5, 8, 6], [2, 1, 3, 8], [6, 7, 8, 5]);
    mkPod(podBLat, -2.4, [5, 8, 4, 7], [8, 3, 1, 2], [7, 6, 2, 3]);
    // guardas a los lados del ruck (de pie, sin entrar: en el ruck solo hay uno de cada equipo)
    guards.forEach((g, i) => { if (g) targets.set(g, { x: bx - 1.5 * dir, y: clamp(by + (i ? 1.9 : -1.9), 1, 69) }); });
    // delanteros que no pueden (en el suelo): que se reincorporen detrás del ruck
    for (const e of fwd) if (!targets.has(e)) targets.set(e, { x: bx - 2.6 * dir, y: clamp(by + (e.pos % 2 ? 2 : -2), 1, 69) });
    const podA = pods[0];
    const aY = podA ? targets.get(podA.tip)!.y : by + podALat * s;
    Object.assign(rel, {
      9: [-1.1, 0],
      // el apertura, en la sombra de la primera tripleta; la línea sale escalonada hacia atrás:
      // cada uno un poco más profundo que el de dentro (nadie por delante de quien le pasa) y
      // sin pasarse, para que pasarla no haga recular mucho. Al correr se van poniendo más planos.
      10: [-5.2, aY - by + 0.8 * s],
      12: [-6.0, lat12 * s],
      13: [-6.8, lat13 * s],
      [openWing]: [-7.4, latW * s],
      15: [-11, ((lat12 + lat13) / 2) * s],
      [blindWing]: blindW >= 9 ? [-6.5, -Math.min(blindW * 0.85, 24) * s] : [-10, openW * 0.8 * s],
    });
    for (const e of att) {
      if (targets.has(e)) continue;
      const r = rel[e.pos] || [-4, 0];
      targets.set(e, { x: clamp(bx + r[0] * dir, -9.5, 109.5), y: clamp(by + r[1], 1, 69) });
    }
  }
  for (const [e, t] of targets) targets.set(e, { x: clamp(t.x, -9.5, 109.5), y: clamp(t.y, 1, 69) });
  // nadie se queda agarrado al ruck además del que entra (los guardas están de pie a los lados)
  const bound: Ent[] = [];

  // Defensa
  const gap = kind === 'scrum' ? 5 : kind === 'tap' ? 9 : kind === 'lineout' ? 8 : kind === 'restart' ? 10 : 1.6;
  const marks = new Map<Ent, Ent>();
  const lineAtt = att.filter((e) => e.pos !== 9 && !bound.includes(e)).map((e) => ({ e, t: targets.get(e)! }));
  lineAtt.sort((a, b) => Math.abs(a.t.y - by) - Math.abs(b.t.y - by));
  const order = [1, 3, 2, 4, 5, 6, 7, 8, 10, 12, 13, 11, 14];
  const defs = order.map((n) => def.find((d) => d.pos === n)).filter(Boolean) as Ent[];
  const sRel: Record<number, [number, number]> = { 1: [-0.6, -1], 2: [-0.6, 0], 3: [-0.6, 1], 4: [-1.6, -0.5], 5: [-1.6, 0.5], 6: [-1.8, -1.4], 7: [-1.8, 1.4], 8: [-2.6, 0] };
  const lRel = (n: number) => { const ts = by < 35 ? -1 : 1; return ({ 2: ts * 6, 1: -ts * 3, 3: -ts * 0.5, 4: ts * 1, 5: ts * 2.4, 6: -ts * 1.8, 7: ts * 3.8, 8: -ts * 4.4 } as Record<number, number>)[n] ?? 0; };
  defs.forEach((d, i) => {
    const a = lineAtt[i];
    if (!a) { targets.set(d, { x: bx + dir * (gap + 3), y: clamp(by - s * Math.max(4, blindW * 0.6), 2, 68) }); return; }
    const inward = Math.sign(by - a.t.y) || 0;
    if (kind === 'scrum' && d.pos <= 8) {
      const r = sRel[d.pos] || [-1, 0];
      targets.set(d, { x: bx + dir * (-r[0] + 0.2), y: clamp(by + r[1], 1, 69) });
    } else if (kind === 'lineout' && d.pos <= 8) {
      targets.set(d, { x: bx + dir * 1.0, y: clamp(by + lRel(d.pos) + 0.6, 1, 69) });
    } else {
      const wingDrop = d.pos === 11 || d.pos === 14 ? 2.5 : 0;
      targets.set(d, { x: clamp(bx + dir * (gap + wingDrop + (d.pos > 8 ? 0.5 : 0)), -9.5, 109.5), y: clamp(a.t.y + inward * 0.9, 1, 69) });
    }
    marks.set(d, a.e);
  });
  const d9 = def.find((d) => d.pos === 9);
  if (d9) targets.set(d9, { x: bx + dir * (kind === 'scrum' ? 1.2 : 2.6), y: clamp(by - s * 1.2, 1, 69) });
  const d15 = def.find((d) => d.pos === 15);
  if (d15) targets.set(d15, { x: clamp(bx + dir * 18, -8, 108), y: clamp(35 + (by - 35) * 0.3 + s * 6, 8, 62) });
  return { targets, marks, bound, side: s, pods };
}
