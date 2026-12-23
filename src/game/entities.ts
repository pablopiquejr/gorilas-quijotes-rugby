import type { Kit, Player } from '../data/types';
import type { PlayCall } from './plays';
import { makeSprite, spriteKey, type SpriteSet } from './render/sprites';
import { clamp } from './rng';

export type EntState = 'idle' | 'run' | 'down' | 'stunned' | 'bound' | 'cheer' | 'out';

/** Cuánto corre un jugador de más al recolocarse entre jugadas (1 = su velocidad). */
/** Recolocarse (entre fases, en el ruck): más rápido que correr, para no esperar. */
export const HUSTLE = 1.55;
/** La defensa se recoloca algo más rápido que corriendo, pero menos que el ataque: quedan huecos, no tripletas sin nadie enfrente. */
export const DEF_REALIGN = 0.95;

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
    this.maxSpeed = 4.6 + this.attr.speed * 0.36; // m/s
    this.facing = team === 0 ? 1 : -1;
  }

  /** Con lo que juega: su valoración de verdad (la oculta, que puede pasar de 10, si la tiene). */
  get attr() { return this.p.hiddenAttributes ?? this.p.attributes; }
  /** Metros que aguanta a tope antes de empezar a frenarse, según su Resistencia. */
  get runFresh() { return (10 + this.attr.stamina * 3) * this.breathMul; }
  /**
   * Multiplicador de velocidad por carrera larga: con poca Resistencia se frena antes, más deprisa
   * y hasta más abajo; con mucha apenas lo nota.
   */
  get runMul() {
    const st = this.attr.stamina;
    const over = this.runM - this.runFresh;
    if (over <= 0) return 1;
    return Math.min(1, Math.max(0.5 + st * 0.03, 1 - over * Math.max(0, 11 - st) * 0.004));
  }
  get canAct() { return this.state !== 'down' && this.state !== 'stunned' && this.state !== 'out'; }

  dist(x: number, y: number) { return Math.hypot(this.x - x, this.y - y); }

  /** Steering simple con aceleración y frenada de llegada (arrive: cuánto apura la frenada). */
  moveTo(tx: number, ty: number, speed: number, dt: number, accel = 14, arrive = 3.2) {
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    let dvx = 0, dvy = 0;
    if (d > 0.05) {
      const s = Math.min(speed, d * arrive);
      dvx = (dx / d) * s; dvy = (dy / d) * s;
    }
    this.steer(dvx, dvy, dt, accel);
  }

  /**
   * Carrera de recolocación (a su sitio para la jugada siguiente): algo por encima de lo que da el jugador,
   * con arrancada y frenada vivas, para que la línea esté montada enseguida. k = 1 es a tope.
   */
  hustle(tx: number, ty: number, dt: number, k = 1) {
    this.moveTo(tx, ty, this.maxSpeed * HUSTLE * k, dt, 30, 4.6);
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

export interface PassFlight { from: Ent; to: Ent; t: number; dur: number; sx: number; sy: number;
  /** Punto al que va el balón, fijado al soltarlo: donde estará el receptor a su ritmo (no le persigue si acelera). */
  ex: number; ey: number;
  forward: boolean; intercepted?: Ent | null; toBase?: boolean; /** Soltado con un rival encima. */ tight?: boolean }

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

/** Tripleta de delanteros: la punta recibe; el interior va pegado a su hombro y el de fuera, un poco más lejos. */
export interface Pod { tip: Ent; inside: Ent | null; outside: Ent | null; out: 1 | -1 }
/** Sitio del interior y del de fuera respecto a la punta (m por detrás y a lo ancho). */
export const POD_IN = { back: 0.9, lat: 1.3 }, POD_OUT = { back: 1.5, lat: 4.4 };
/** Hasta dónde se cierra el de fuera cuando se lanza hacia dentro (rojo y negro), respecto a la punta. */
export const POD_DIVE = { back: 1.1, lat: 2.7 };

export interface Formation { targets: Map<Ent, { x: number; y: number }>; marks: Map<Ent, Ent>; bound: Ent[]; side: 1 | -1; pods: Pod[] }

export type SetKind = 'ruck' | 'scrum' | 'lineout' | 'restart' | 'tap';

export interface FormOpts {
  /** FUENLABRADA: el 10 se adelanta para recibir del 9 y la primera tripleta va por fuera de él. */
  tenFirst?: boolean;
  /** Tripleta ya decidida (touch reducida: los que sobran), [punta, interior, fuera]. Es la única que se monta. */
  pod?: Ent[];
  /** Jugada de la línea que va a salir: en cruz, sombra y zaguero los centros se ponen ya donde arranca su carrera. */
  line?: PlayCall;
}

/** Delanteros que sobran en la touch reducida: montan la tripleta (punta, interior y el de fuera). El 8 se queda en la fila. */
export const SHORT_POD = [6, 3, 7];

/** Velocidad del pase (m/s). */
export const PASS_V = 17;
/**
 * Lo que se retrasa cada uno de la línea, al salir, por cada metro que está más abierto que quien se la va a pasar. Es
 * casi lo que corre a tope mientras le vuela el balón (OpenPlay.passDepth): así la coge lanzado y no en parado.
 */
const LINE_SLOPE = 0.4;
/** Lo más hondo que sale el ala respecto al 10 (más atrás no llegaría a tiempo de recibir). */
const WING_MAX = 11.5;

/**
 * Sitio del 12 y del 13 en las jugadas de la línea: metros por fuera del 10 y cuánto se atrasan (-) o adelantan (+) sobre
 * la línea. En la sombra el 13 sale por fuera del 12, plano, corre recto y luego se lanza en curva hacia el 10 hasta casi
 * quitarle el balón de las manos (se lleva a su defensor y al del 12 hacia dentro); el 12, hondo, detrás de él, no se
 * choca con él y la recibe por su espalda. En la cruz el 12
 * recibe del 10, cerca, y se la devuelve al 10, que se redobla: el 13 espera abierto y hondo, para el pase que sale del
 * redoble.
 */
const LINE_SET: Partial<Record<PlayCall, { lat: [number, number]; dep: [number, number] }>> = {
  heineken: { lat: [9, 18], dep: [0, 0] },
  cruz: { lat: [4.5, 11], dep: [-0.5, -1.5] },
  sombra: { lat: [7.5, 11.5], dep: [-1.8, 1.5] },
  zaguero: { lat: [6.5, 13.5], dep: [0, 0] },
};

/**
 * Coloca a ambos equipos para una nueva fase.
 * dir: sentido de ataque del equipo atacante (+1 hacia x creciente).
 * En juego abierto el ataque se ordena en dos tripletas de delanteros (la primera en el lado abierto,
 * con el apertura en su sombra) y una línea de tres cuartos escalonada hasta la banda.
 */
export function formation(att: Ent[], def: Ent[], bx: number, by: number, dir: 1 | -1, kind: SetKind, prefSide?: 1 | -1, o: FormOpts = {}): Formation {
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
  const setPod = (lat: number, dep: number, tip: Ent | null, inside: Ent | null, outside: Ent | null) => {
    if (!tip) return;
    const out: 1 | -1 = lat * s >= 0 ? s : (-s as 1 | -1);
    const tx = bx + dep * dir, ty = clamp(by + lat * s, 2, 68);
    targets.set(tip, { x: tx, y: ty });
    if (inside) targets.set(inside, { x: tx - POD_IN.back * dir, y: clamp(ty - out * POD_IN.lat, 1, 69) });
    if (outside) targets.set(outside, { x: tx - POD_OUT.back * dir, y: clamp(ty + out * POD_OUT.lat, 1, 69) });
    pods.push({ tip, inside, outside, out });
  };

  // --- Anchos de la línea (m desde el balón hacia el lado abierto)
  // el 10 que recibe del 9 (fuenlabrada) se pone cerca y la tripleta, unos metros por fuera de él
  const near10 = Math.min(6.5, Math.max(5, openW * 0.18));
  const podALat = o.tenFirst ? near10 + 5 : Math.min(7, Math.max(5, openW * 0.22));
  const blindPod = blindW >= 12;
  const podBLat = blindPod ? -Math.min(6.5, blindW * 0.5) : podALat + 8.5; // en lateral relativo al lado abierto
  const lined = setPiece && !o.pod; // fase estática sin tripleta suelta: solo la línea
  const lat10 = o.tenFirst ? near10 : lined ? Math.min(9, Math.max(6, openW * 0.2)) : podALat + 0.8;
  const set = o.line ? LINE_SET[o.line] : undefined;
  const lat12 = set ? Math.min(openW * 0.78, lat10 + set.lat[0])
    : lined ? openW * 0.42 : Math.min(openW * 0.78, Math.max(podALat + 8, blindPod || o.pod ? 0 : podBLat + 7.5, openW * 0.45));
  const lat13 = set ? Math.min(openW * 0.88, lat10 + set.lat[1])
    : lined ? openW * 0.64 : Math.min(openW * 0.88, Math.max(lat12 + 7, openW * 0.68));
  /** El centro más abierto: el ala se pone por fuera de él. */
  const latOut = Math.max(lat12, lat13);
  const latW = set ? Math.min(openW * 0.95, latOut + 14) : openW * (lined ? 0.94 : 0.95);
  /** El 15, entre los centros; en la cruz, por fuera del 13, para dejarle sitio al 10 cuando sale del redoble. */
  const lat15 = o.line === 'cruz' ? Math.min(openW * 0.9, latOut + 4) : (lat12 + lat13) / 2;
  /** Altura de los centros: escalonados hacia atrás desde el 10, cada uno hondo respecto a quien se la va a pasar. */
  const centres = (x10: number) => ({
    x12: x10 - (lat12 - lat10) * LINE_SLOPE + (set?.dep[0] ?? 0),
    x13: x10 - (lat13 - lat10) * LINE_SLOPE + (set?.dep[1] ?? 0),
  });
  // la línea se monta a partir del 10; el ala, hondo respecto al centro más abierto (quien se la va a pasar). En la
  // sombra, respecto al 12, que es quien la lleva (el 13 va plano porque es el señuelo)
  const line = (x10: number) => {
    const { x12, x13 } = centres(x10);
    const xOut = o.line === 'sombra' ? x12 : lat13 >= lat12 ? x13 : x12;
    return {
      12: [x12, lat12 * s] as [number, number],
      13: [x13, lat13 * s] as [number, number],
      [openWing]: [Math.max(x10 - WING_MAX, xOut - (latW - latOut) * LINE_SLOPE), latW * s] as [number, number],
    };
  };
  /** El 15, por detrás de los centros (y siempre por detrás del 12). */
  const behind = (x10: number, gap: number) => { const { x12, x13 } = centres(x10); return Math.min((x12 + x13) / 2, x12) - gap; };

  if (setPiece) {
    // tres cuartos detrás de la fase estática (con tripleta suelta, un poco más atrás: el 10 va detrás de ella). En la
    // touch, a los 10 m del reglamento desde el principio: el saque los coloca ahí y al ganarla no se adelantan de golpe
    const lineBack = kind === 'lineout' ? (o.pod ? 5.4 : 4.4) : 0;
    const d = deep - (o.pod ? 2.2 : 0) - lineBack;
    Object.assign(rel, {
      9: [-1.1, 0],
      10: [-3.6 + d, lat10 * s],
      ...line(-3.6 + d),
      15: [Math.min(-11.5 + d, set && o.line !== 'zaguero' ? behind(-3.6 + d, 3.5) : 0), (set ? lat15 : openW * 0.52) * s],
      [blindWing]: blindW >= 9 ? [-5 + d, -Math.min(blindW * 0.85, 24) * s] : [-9 + d, (set ? latOut + 6 : openW * 0.8) * s],
    });
    if (kind === 'scrum') {
      Object.assign(rel, { 1: [-0.6, -1], 2: [-0.6, 0], 3: [-0.6, 1], 4: [-1.6, -0.5], 5: [-1.6, 0.5], 6: [-1.8, -1.4], 7: [-1.8, 1.4], 8: [-2.6, 0], 9: [-3.2, 0.8 * s] });
    } else {
      const ts = by < 35 ? -1 : 1; // hacia la banda
      Object.assign(rel, { 2: [-1.2, ts * 6], 1: [-0.4, -ts * 3], 3: [-0.4, -ts * 0.5], 4: [-0.4, ts * 1], 5: [-0.4, ts * 2.4], 6: [-0.4, -ts * 1.8], 7: [-0.4, ts * 3.8], 8: [-0.4, -ts * 4.4], 9: [-2.2, -ts * 1.5] });
    }
    if (o.pod) {
      const [tip, inside, outside] = o.pod.filter((e) => e.canAct);
      setPod(podALat, -4.6 - lineBack, tip ?? null, inside ?? null, outside ?? null);
    }
    for (const e of att) {
      if (targets.has(e)) continue;
      const r = rel[e.pos] || [-4, 0];
      targets.set(e, { x: clamp(bx + r[0] * dir, -9.5, 109.5), y: clamp(by + r[1], 1, 69) });
    }
  } else {
    // --- Juego abierto: dos tripletas y la línea
    const x10 = o.tenFirst ? -3.2 : -5.2;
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
      setPod(lat, dep, tip, tip && take(inP), tip && take(outP));
    };
    mkPod(podALat, o.tenFirst ? -4.4 : -2.2, [4, 5, 8, 6], [2, 1, 3, 8], [6, 7, 8, 5]);
    mkPod(podBLat, -2.4, [5, 8, 4, 7], [8, 3, 1, 2], [7, 6, 2, 3]);
    // guardas a los lados del ruck (de pie, sin entrar: en el ruck solo hay uno de cada equipo)
    guards.forEach((g, i) => { if (g) targets.set(g, { x: bx - 1.5 * dir, y: clamp(by + (i ? 1.9 : -1.9), 1, 69) }); });
    // delanteros que no pueden (en el suelo): que se reincorporen detrás del ruck
    for (const e of fwd) if (!targets.has(e)) targets.set(e, { x: bx - 2.6 * dir, y: clamp(by + (e.pos % 2 ? 2 : -2), 1, 69) });
    Object.assign(rel, {
      9: [-1.1, 0],
      // el apertura, en la sombra de la primera tripleta, y la línea escalonada desde él. En la FUENLABRADA el 10
      // no va detrás de la tripleta: es quien recibe del 9, por dentro de ella.
      10: [x10, lat10 * s],
      ...line(x10),
      15: [o.line === 'zaguero' ? -10.8 : Math.min(-12.5, behind(x10, 3.5)), lat15 * s],
      [blindWing]: blindW >= 9 ? [-6.5, -Math.min(blindW * 0.85, 24) * s] : [-10, (set ? latOut + 6 : openW * 0.8) * s],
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
  // (en la melé, desde la base del 8: cinco metros por detrás del último pie de los suyos)
  const gap = kind === 'scrum' ? 10 : kind === 'tap' ? 9 : kind === 'lineout' ? 10 : kind === 'restart' ? 10 : 1.6;
  const marks = new Map<Ent, Ent>();
  // touch reducida: los suyos que sobran defienden enfrente de la tripleta y los demás se reparten el resto
  const podded = kind === 'lineout' ? o.pod ?? [] : [];
  podded.forEach((a, i) => {
    const d = def.find((x) => x.pos === SHORT_POD[i]);
    const t = targets.get(a);
    if (!d || !t) return;
    targets.set(d, { x: bx + dir * gap, y: clamp(t.y + (Math.sign(by - t.y) || 0) * 0.5, 1, 69) });
    marks.set(d, a);
  });
  // (en la melé, de nuestro zaguero se ocupa el suyo: así el último de los suyos marca al ala)
  const lineAtt = att.filter((e) => e.pos !== 9 && !(kind === 'scrum' && e.pos === 15) && !bound.includes(e) && !podded.includes(e)).map((e) => ({ e, t: targets.get(e)! }));
  lineAtt.sort((a, b) => Math.abs(a.t.y - by) - Math.abs(b.t.y - by));
  const order = [1, 3, 2, 4, 5, 6, 7, 8, 10, 12, 13, 11, 14];
  const defs = order.map((n) => def.find((d) => d.pos === n)).filter((d) => d && !marks.has(d)) as Ent[];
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
  // los sitios se reparten entre los del mismo grupo (delanteros con delanteros, tres cuartos con tres cuartos) para
  // que cada uno vaya al que le pilla más cerca: si no, un ala cruzaba el campo entero y llegaba tarde
  if (kind === 'ruck' || kind === 'tap' || kind === 'restart') {
    const fw = (d: Ent) => d.pos <= 8;
    for (let pass = 0; pass < 3; pass++) {
      let swapped = false;
      for (let i = 0; i < defs.length; i++) for (let j = i + 1; j < defs.length; j++) {
        const p = defs[i], q = defs[j];
        if (fw(p) !== fw(q)) continue;
        const tp = targets.get(p), tq = targets.get(q);
        if (!tp || !tq) continue;
        if (p.dist(tq.x, tq.y) + q.dist(tp.x, tp.y) + 0.5 < p.dist(tp.x, tp.y) + q.dist(tq.x, tq.y)) {
          targets.set(p, tq); targets.set(q, tp);
          const mp = marks.get(p), mq = marks.get(q);
          if (mq) marks.set(p, mq); else marks.delete(p);
          if (mp) marks.set(q, mp); else marks.delete(q);
          swapped = true;
        }
      }
      if (!swapped) break;
    }
  }
  const d9 = def.find((d) => d.pos === 9);
  if (d9) targets.set(d9, { x: bx + dir * (kind === 'scrum' ? 1.2 : 2.6), y: clamp(by - s * 1.2, 1, 69) });
  const d15 = def.find((d) => d.pos === 15);
  if (d15) targets.set(d15, { x: clamp(bx + dir * 18, -8, 108), y: clamp(35 + (by - 35) * 0.3 + s * 6, 8, 62) });
  // pegados a su línea de ensayo: si la línea de fuera de juego (o el sitio del zaguero) cae dentro de su zona de
  // ensayo, se ponen sobre su propia línea, no metidos detrás (desde ahí no podrían defender)
  const tryLine = dir > 0 ? 100 : 0;
  for (const d of def) {
    const t = targets.get(d);
    if (t && (t.x - tryLine) * dir > 0) targets.set(d, { x: tryLine, y: t.y });
  }
  return { targets, marks, bound, side: s, pods };
}
