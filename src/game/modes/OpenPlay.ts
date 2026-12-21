import type { Match, Mode, UserBallOpts } from '../Match';
import { Ent, formation, type Formation, type Pod, type SetKind } from '../entities';
import { CROSSBAR, FONT, G, POST_HALF, PX_Y, VIEW_W } from '../constants';
import { clamp } from '../rng';
import { crowd, sfx } from '../audio';
import { bar, dotted, drawButton, ellipse, hit, text, textOutline, type Button } from '../render/draw';
import { shortName } from '../../data/positions';
import { DEFAULT_LINE, LINE_PLAYS, POD_PLAYS, isPodPlay, playColor, playHelp, playLabel, type PlayCall } from '../plays';

type Sub = 'setup' | 'live' | 'ruck' | 'dead';

interface Ruck {
  t: number; x: number; y: number;
  attFirst: number | null; defFirst: number | null;
  boost: number; attRun: Ent[]; defRun: Ent[]; tackled: Ent; tackler: Ent;
  /** Pulso del ruck: 1 = nuestro, 0 = suyo. Se gana tocando rápido mientras el jugador está en el suelo. */
  power: number; taps: number; flash: number;
  /** Forma de la fase siguiente: mientras dura el ruck cada uno va a su sitio, detrás del balón. */
  form: Formation;
  /** Primer ruck de la posesión, ya ganado: se eligen dos jugadas encadenadas y luego sale el balón. */
  choose: { pod: PlayCall | null; line: PlayCall | null; t: number } | null;
  picked: { pod: PlayCall; line: PlayCall } | null;
  /** Ruck ganado (el balón sale en cuanto se eligen las jugadas). */
  won?: boolean;
}

/** Duración del ruck (tiempo de juego): corto, para que el juego no se pare. */
const RUCK_T = 1.5;
/** Tiempo para elegir las jugadas al ganar el primer ruck (luego salen las últimas elegidas). */
const CHOOSE_T = 4.5;
/** Panel de jugadas del primer ruck (arriba y centrado, lejos de los botones y del joystick). */
const CH = { y: 30, w: 340, h: 82, get x() { return Math.round(VIEW_W / 2 - 170); } };
/** Pase adelantado: si el receptor está más de esto por delante del pasador. */
const FWD_TOL = 0.5;
/** Joystick para mover al portador (abajo a la izquierda). */
const JOY = { x: 60, y: 204, r: 26 };

/** PHASE_PLAY: posesión del usuario en juego abierto. */
export class OpenPlay implements Mode {
  name = 'PHASE_PLAY';
  showField = true;
  multiTouch = true;
  m: Match;
  sub: Sub = 'setup';
  kind: SetKind;
  bx: number; by: number;
  form: Formation;
  /** Tripletas de delanteros de esta fase. */
  pods: Pod[] = [];
  setupT = 0;
  carrier: Ent | null = null;
  lastPasser: Ent | null = null;
  jogT = 0;
  slowT = 0;
  evadeT = 0; dodgeT = 0; dodgeDir = 0; dodgeCd = 0;
  steerY: number | null = null;
  drag: { id: number; x: number; y: number; ty0: number; t: number; moved: number; flicked: boolean; target: Ent | null } | null = null;
  joy: { id: number; nx: number; ny: number } | null = null;
  keys = { up: false, down: false };
  kickAim = false;
  aiming = false;
  aimId: number | null = null;
  aim: { x: number; y: number } | null = null;
  chasers: Ent[] = [];
  chaseT = 0;
  reactT: number;
  ruck: Ruck | null = null;
  carryStart = 0;
  deadT = 0;
  deadCb: (() => void) | null = null;
  kickLand: { x: number; y: number } | null = null;
  kickX = 0; kickY = 0;
  looseT = 0;
  gatherT = 0;
  kickBtn: Button = { id: 'kick', x: VIEW_W - 108, y: 208, w: 48, h: 40, label: 'PATADA' };
  // izquierda del portador = hacia arriba en pantalla (ataca hacia la derecha)
  // Lado derecho: pases y patada. El lado izquierdo es para el joystick.
  passL: Button = { id: 'passL', x: VIEW_W - 54, y: 208, w: 48, h: 18, label: '  IZQ', color: '#3949AB' };
  passR: Button = { id: 'passR', x: VIEW_W - 54, y: 230, w: 48, h: 18, label: '  DCHA', color: '#3949AB' };
  /** Cuadro de controles al empezar (solo con «Mostrar controles» en Ajustes). */
  hintT: number;
  lastBallX = 0;
  passChecked = new Set<Ent>();
  /** El 9 espera en la base del ruck hasta que el usuario actúa (o pase automático al apertura). */
  atBase = false;
  baseT = 0;
  /** Delantero que limpia el ruck: se queda encima y el balón queda en el suelo detrás de él, para el 9. */
  cleaner: Ent | null = null;
  /** El 9 que viene corriendo a la base (recogió otro). */
  nineComing: Ent | null = null;
  /** Touch ganada: el saltador espera el pase; si no se pasa, se monta el maul. */
  jumper: Ent | null = null;
  /** Maul tras la touch: empuja hacia delante hasta que se saca (toque) o se para. */
  maul: { t: number; v: number; vt: number; stall: number; us: Ent[]; them: Ent[] } | null = null;
  /** Pase pedido desde el saltador o el maul: primero va al 9 y el 9 se la da a este. */
  afterBase: Ent | null = null;
  /** Jugada en marcha: la de la línea pedida en la melé o touch, o la de la tripleta pedida en el primer ruck. */
  /** pair (solo la cruz): quién se cruza con el siguiente; 10 (10-12, tras ruck) o 12 (los centros, en melé y touch). */
  play: { call: PlayCall; active: boolean; pair?: 10 | 12 } | null = null;
  /** Jugada de la línea que va detrás de la de la tripleta: arranca cuando el balón va al 10 (o en el ruck siguiente). */
  thenPlay: PlayCall | null = null;
  /** Defensores que muerden el señuelo de la jugada en marcha (sombra: el 13; cruz: el portador). */
  private bite: { play: object; decoy: Ent | null; set: Set<Ent> } | null = null;
  /** Rucks ganados ya en esta posesión: en el primero se eligen las dos jugadas. */
  rucks = 0;
  choiceBtns: { b: Button; call: PlayCall; row: 0 | 1 }[] = [];
  /** Punta de la tripleta que acaba de recibir del 9: decide en un momento (rojo, negro o chocar). */
  podAuto: { tip: Ent; pod: Pod; t: number } | null = null;
  /** Pase automático (el saltador de la touch se la da al 9). */
  autoPass: { to: Ent; t: number; toBase: boolean } | null = null;
  opts: UserBallOpts;

  /**
   * @param continuous el juego no se para ni se recoloca a nadie (tras ruck, melé, touch o recogida):
   *   se sigue jugando desde donde está cada uno.
   */
  constructor(m: Match, bx: number, by: number, kind: SetKind, continuous = false, opts: UserBallOpts = {}) {
    this.m = m;
    this.kind = kind;
    this.opts = opts;
    this.bx = clamp(bx, 1, 97);
    this.by = kind === 'lineout' ? by : clamp(by, 6, 64);
    const keep = kind === 'ruck' ? m.lastSide : undefined;
    this.form = formation(m.user, m.opp, this.bx, this.by, 1, kind, keep);
    m.lastSide = this.form.side;
    const L = m.oppLevel;
    this.reactT = clamp(0.75 - L * 0.045, 0.25, 0.7) + (kind === 'tap' ? 0.4 : 0);
    if (continuous && kind === 'restart') this.reactT = 0.1;
    // si se viene con el joystick pulsado (ruck tras ruck), se mantiene
    const prev = m.mode;
    if (continuous && prev instanceof OpenPlay && prev.joy) this.joy = { ...prev.joy };
    const b = m.ball;
    b.holder = null; b.state = 'dead'; b.x = this.bx - 0.3; b.y = this.by; b.z = 0; b.vx = b.vy = b.vz = 0; b.pass = null;
    for (const e of m.all) {
      if (e.state === 'cheer') e.state = 'run';
      e.offsideHold = 0;
      const t = this.form.targets.get(e);
      if (t) { e.tx = t.x; e.ty = t.y; }
    }
    if (opts.play) this.play = { call: opts.play, active: true, pair: kind === 'scrum' || kind === 'lineout' ? 12 : 10 };
    this.thenPlay = opts.then ?? null;
    this.rucks = opts.rucks ?? 0;
    this.hintT = m.firstPossession && m.cfg.settings.showHints ? 7 : 0;
    m.firstPossession = false;
    m.stats.phases++;
    if ((kind === 'restart' || kind === 'tap') && !continuous) m.snapCamera();
    if (continuous) this.goLive();
  }

  /** El reloj se para mientras se eligen las jugadas del primer ruck. */
  get clockRunning() { return this.sub !== 'dead' && !this.ruck?.choose; }
  get L() { return this.m.oppLevel; }
  private get gqj() { return this.m.cfg.userTeam.teamId === 'GQJ'; }

  focus() {
    const b = this.m.ball;
    if (this.sub === 'setup') return { x: this.bx + 6, y: this.by, lead: 40 };
    return { x: b.x, y: b.y, lead: b.state === 'air' ? 30 : 70 };
  }

  hudRight() {
    const x = this.carrier ? this.carrier.x : this.m.ball.x;
    let zone: string;
    if (Math.abs(x - 78) < 3) zone = 'LÍNEA 22M';
    else if (Math.abs(x - 50) < 3) zone = 'MEDIO CAMPO';
    else if (Math.abs(x - 22) < 3) zone = '22 PROPIA';
    else if (x >= 95) zone = '¡A 5M!';
    else zone = `A ${Math.max(0, Math.round(100 - x))}M`;
    const lab = this.chainLabel();
    const head = lab ? `JUGADA ${lab}` : `FASE ${this.m.phase}`;
    return `${head} | ${zone}`;
  }

  /** Jugadas en marcha: "NEGRO > CRUZ" (tripleta y luego línea) o solo una. */
  private chainLabel(): string | null {
    const calls: PlayCall[] = [];
    if (this.play?.active) calls.push(this.play.call);
    if (this.thenPlay) calls.push(this.thenPlay);
    return calls.length ? calls.map((c) => playLabel(c, this.gqj)).join(' > ') : null;
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    const m = this.m;
    if (this.hintT > 0) this.hintT -= dt;
    if (this.sub === 'setup') this.updateSetup(dt);
    else if (this.sub === 'live') this.updateLive(dt);
    else if (this.sub === 'ruck') this.updateRuck(dt);
    else if (this.sub === 'dead') {
      for (const e of m.all) { e.steer(0, 0, dt, 8); }
      this.deadT -= dt;
      if (this.deadT <= 0 && this.deadCb) { const cb = this.deadCb; this.deadCb = null; cb(); return; }
    }
    for (const e of m.all) e.integrate(dt);
    m.ball.follow();
    if (this.sub === 'live' && this.atBase && this.cleaner && this.carrier && m.ball.holder === this.carrier && m.ball.state === 'held') {
      const b = m.ball;
      b.x = this.bx - 0.4; b.y = this.by; b.z = 0.08;
    }
  }

  // ------------------------------------------------------------------ maul (touch sin pase)
  private startMaul() {
    const m = this.m;
    const c = this.jumper!;
    const us = m.user.filter((e) => e !== c && e.pos <= 8 && e.canAct && e.state !== 'down').sort((a, b) => a.dist(c.x, c.y) - b.dist(c.x, c.y)).slice(0, 6);
    const them = m.opp.filter((e) => e.pos <= 8 && e.canAct && e.state !== 'down').sort((a, b) => a.dist(c.x, c.y) - b.dist(c.x, c.y)).slice(0, 5);
    this.maul = { t: 0, v: 0, vt: 0, stall: 0, us, them };
    m.float('¡MAUL!', c.x, c.y, '#FFD54F');
    sfx.beat();
  }

  private endMaul() {
    const mm = this.maul;
    if (!mm) return;
    // el balón sale de donde ha llegado el maul: ahí está ahora la base y la línea de fuera de juego
    const c = this.jumper;
    if (c) {
      this.bx = c.x - 0.5; this.by = clamp(c.y, 1, 69);
      const m = this.m;
      this.form = formation(m.user, m.opp, this.bx, this.by, 1, 'ruck', this.form.side);
      for (const d of m.opp) { const t = this.form.targets.get(d); if (t && d.state !== 'bound') { d.tx = t.x; d.ty = t.y; } d.mark = this.form.marks.get(d) || d.mark; }
    }
    for (const e of [...mm.us, ...mm.them]) if (e.state === 'bound') e.timer = 0.35;
    this.maul = null;
  }

  /** Empuje del maul: según los delanteros de cada lado (fuerza y melé) y un poco de suerte. */
  private updateMaul(dt: number) {
    const m = this.m;
    const mm = this.maul!;
    const c = this.carrier;
    if (!c || c !== this.jumper || m.ball.holder !== c) { this.endMaul(); return; }
    mm.t += dt;
    mm.vt -= dt;
    if (mm.vt <= 0) {
      mm.vt = 0.7;
      const pack = (l: Ent[]) => (l.length ? l.reduce((s, e) => s + (e.attr.strength + e.attr.scrum) / 2, 0) / l.length : 5) + l.length * 0.25;
      const us = pack([c, ...mm.us]), them = pack(mm.them) + (this.L - 6) * 0.15;
      mm.v = clamp(0.9 + (us - them) * 0.22 + m.rng.range(-0.45, 0.45), -0.2, 2.0);
    }
    c.x += mm.v * dt; c.vx = 0; c.vy = 0; c.facing = 1;
    const place = (e: Ent, x: number, y: number) => {
      if (!e.canAct) return;
      e.x += (x - e.x) * Math.min(1, dt * 6); e.y += (clamp(y, 1, 69) - e.y) * Math.min(1, dt * 6);
      e.vx = 0; e.vy = 0; e.state = 'bound'; e.timer = 0.4;
    };
    const US = [[-0.6, -1.0], [-0.6, 1.0], [-1.3, -0.6], [-1.3, 0.6], [-1.9, -1.0], [-1.9, 1.0]];
    const THEM = [[0.9, 0], [0.9, -1.0], [0.9, 1.0], [1.6, -0.5], [1.6, 0.5]];
    mm.us.forEach((e, i) => place(e, c.x + US[i][0], c.y + US[i][1]));
    mm.them.forEach((e, i) => { place(e, c.x + THEM[i][0], c.y + THEM[i][1]); e.facing = -1; });
    // el 9 detrás del maul; la defensa que no está en el maul retrocede con él
    const nine = m.user.find((e) => e.pos === 9 && e.canAct);
    if (nine && !mm.us.includes(nine)) nine.moveTo(c.x - 2.8, c.y, nine.maxSpeed, dt);
    for (const d of m.opp) if (d.canAct && !mm.them.includes(d) && d.x < c.x + 4) d.moveTo(c.x + 4.5, d.y, d.maxSpeed, dt);
    if (c.x >= 100) { this.endMaul(); this.scoreTry(c); return; }
    mm.stall = mm.v < 0.3 ? mm.stall + dt : 0;
    // parado o mucho rato: ¡úsala! (el balón sale al 9, que espera el pase)
    if (mm.stall > 1.6 || mm.t > 7) {
      m.float('¡ÚSALA!', c.x, c.y, '#FFD54F');
      if (nine && nine !== c) this.pass(nine, true); else this.endMaul();
    }
  }

  private updateSetup(dt: number) {
    const m = this.m;
    this.setupT += dt;
    for (const e of m.all) {
      if (!e.canAct) continue;
      const t = this.form.targets.get(e);
      if (t) e.moveTo(t.x, t.y, e.maxSpeed * (e.pos >= 9 ? 1.45 : 1.15), dt);
    }
    // Espera a que la línea de tres cuartos esté formada (máx. 2 s)
    const dur = this.kind === 'restart' ? 1.3 : 0.95;
    const formed = m.user.every((e) => e.pos < 10 || !e.canAct || (() => { const t = this.form.targets.get(e); return !t || e.dist(t.x, t.y) < 4; })());
    if (this.setupT >= dur && (formed || this.setupT >= 2)) this.goLive();
  }

  private goLive() {
    const m = this.m;
    this.sub = 'live';
    const nine = m.user.find((e) => e.pos === 9)!;
    const given = this.opts.carrier && this.opts.carrier.canAct ? this.opts.carrier : null;
    // Si el 9 no está en su sitio (lejos), recoge el jugador más cercano al balón
    let c = given || nine;
    if (!given && (nine.dist(this.bx, this.by) > 4 || !nine.canAct)) {
      c = m.user.filter((e) => e.canAct).sort((a, b) => a.dist(this.bx, this.by) - b.dist(this.bx, this.by))[0] || nine;
    }
    this.setCarrier(c);
    this.jogT = 0;
    // el balón espera en la base (ruck, melé) o en manos del saltador (touch) hasta que se pase
    this.atBase = (!given && this.kind !== 'restart') || (!!given && this.kind === 'lineout' && given !== nine);
    this.baseT = 0;
    this.jumper = given && this.kind === 'lineout' && given !== nine ? given : null;
    this.maul = null; this.afterBase = null; this.cleaner = null;
    // Forma de ataque: tras melé, touch o recogida, los delanteros salen hacia las tripletas
    const shape = this.kind === 'ruck' || this.kind === 'tap' ? this.form : formation(m.user, m.opp, this.bx, this.by, 1, 'tap', this.form.side);
    this.pods = shape.pods;
    for (const e of m.user) {
      const t = shape.targets.get(e);
      if (!t) continue;
      e.offX = t.x - this.bx;
      e.offY = t.y - this.by;
      if (this.form.bound.includes(e) && e !== c && e.dist(this.bx, this.by) < 3.5) { e.state = 'bound'; e.timer = 0.9; e.offX = -3; }
    }
    for (const d of m.opp) d.mark = this.form.marks.get(d) || null;
    const d9 = m.opp.find((d) => d.pos === 9);
    if (d9) d9.mark = nine;
    // ruck: un delantero se queda limpiando encima del balón; el 9, detrás, espera para levantarlo
    if (this.atBase && this.kind === 'ruck' && c === nine) {
      const fw = m.user.filter((e) => e.pos <= 8 && e.canAct && e.state !== 'down' && !this.pods.some((p) => p.tip === e || p.inside === e || p.outside === e))
        .sort((a, b) => a.dist(this.bx, this.by) - b.dist(this.bx, this.by));
      const cl = fw[0] ?? m.user.filter((e) => e.pos <= 8 && e.canAct && e.state !== 'down').sort((a, b) => a.dist(this.bx, this.by) - b.dist(this.bx, this.by))[0];
      if (cl) {
        this.cleaner = cl;
        cl.x = this.bx + 0.5; cl.y = this.by; cl.vx = cl.vy = 0; cl.facing = 1;
        cl.state = 'bound'; cl.timer = 999;
      }
      nine.x = this.bx - 1.5; nine.y = this.by; nine.vx = nine.vy = 0; nine.facing = 1;
    }
    const lab = this.chainLabel();
    if (lab) m.float(`JUGADA: ${lab}`, c.x - 3, c.y + 7, '#FFD54F');
    sfx.beat();
  }

  /** El balón sale de la base: la defensa empieza a subir. */
  private release() {
    if (!this.atBase) return;
    this.atBase = false;
    if (this.cleaner) { this.cleaner.timer = 0.5; this.cleaner = null; }
    this.nineComing = null;
    if (this.maul) this.endMaul();
    this.jumper = null;
    this.jogT = 0.35;
  }

  private setCarrier(e: Ent) {
    const b = this.m.ball;
    const prev = this.lastPasser;
    this.carrier = e;
    b.holder = e; b.state = 'held';
    this.carryStart = e.x;
    if (e.team === 0) this.m.log.carries++;
    this.passChecked.clear();
    // tripleta: si la punta recibe del 9, decide en un momento (rojo, negro o chocar)
    const pod = this.pods.find((p) => p.tip === e);
    if (pod && prev && prev.pos === 9) this.podAuto = { tip: e, pod, t: 0.35 };
    // fin de la jugada de línea cuando recibe quien la termina
    const p = this.play;
    if (p?.active && this.playDone(p, e)) {
      p.active = false;
      this.m.float(`¡${playLabel(p.call, this.gqj)}!`, e.x, e.y, '#FFD54F');
    }
  }

  /** ¿Recibe quien termina la jugada? (cruz: el que se cruza; sombra: el 12; zaguero: el 15; heineken: el ala). */
  private playDone(p: { call: PlayCall; pair?: 10 | 12 }, e: Ent): boolean {
    const call = p.call;
    if (call === 'cruz') return e.pos === ((p.pair ?? 10) === 10 ? 12 : 13);
    if (call === 'sombra') return e.pos === 12;
    if (call === 'zaguero') return e.pos === 15;
    if (call === 'heineken') return e.pos === 11 || e.pos === 14;
    return false;
  }

  /** Ala del lado abierto respecto al portador (para acabar el HEINEKEN). */
  private openWing(c: Ent): Ent | null {
    const s = this.form.side;
    const wings = this.m.user.filter((e) => (e.pos === 11 || e.pos === 14) && e.canAct && e.state !== 'bound');
    wings.sort((a, b) => (b.y - c.y) * s - (a.y - c.y) * s);
    return wings[0] ?? null;
  }

  private loseCarrier() {
    if (this.carrier) {
      this.m.recordCarry(this.carrier, this.carrier.x - this.carryStart);
      if (this.carrier.x - this.carryStart >= 15) this.m.log.bigGains++;
    }
    this.carrier = null;
  }

  private isForward(from: Ent, to: Ent) { return to.x > from.x + FWD_TOL; }

  private updateLive(dt: number) {
    const m = this.m;
    // quien no lleva el balón recupera el aliento
    for (const e of m.all) if (e !== this.carrier || m.ball.holder !== e) e.runM = Math.max(0, e.runM - 4 * dt);
    const b = m.ball;
    this.dodgeCd -= dt; this.evadeT -= dt; this.slowT -= dt;
    if (this.jogT > 0) this.jogT -= dt;

    // --- decisiones automáticas: saltador -> 9 y punta de la tripleta
    if (this.autoPass && this.carrier && b.holder === this.carrier) {
      this.autoPass.t -= dt;
      if (this.autoPass.t <= 0) { const ap = this.autoPass; this.autoPass = null; if (ap.to.canAct) this.pass(ap.to, ap.toBase); }
    }
    if (this.podAuto) {
      const pa = this.podAuto;
      if (b.holder !== pa.tip || this.carrier !== pa.tip || !pa.tip.canAct) this.podAuto = null;
      else if ((pa.t -= dt) <= 0) { this.podAuto = null; this.podCall(pa.tip, pa.pod); }
    }

    const c = this.carrier;
    const holding = !!c && b.holder === c && c.canAct;

    // --- portador
    if (holding && this.autoPass) {
      c!.steer(0, 0, dt, 20);
    } else if (holding && this.atBase) {
      if (!this.maul) c!.steer(0, 0, dt, 20);
      this.baseT += dt;
      // ruck en el que recogió otro porque el 9 estaba lejos: el 9 llega corriendo, se pone detrás y el otro limpia
      const nine = this.kind === 'ruck' && c!.pos !== 9 && !this.jumper ? m.user.find((e) => e.pos === 9 && e.canAct && e.state !== 'down') : undefined;
      this.nineComing = nine ?? null;
      if (nine) {
        nine.moveTo(this.bx - 1.5, this.by, nine.maxSpeed, dt, 20);
        if (nine.dist(this.bx - 1.5, this.by) < 1.2) {
          const fw = c!;
          this.carrier = nine; b.holder = nine; b.state = 'held';
          this.cleaner = fw;
          fw.x = this.bx + 0.5; fw.y = this.by; fw.vx = fw.vy = 0; fw.facing = 1; fw.state = 'bound'; fw.timer = 999;
          nine.vx = nine.vy = 0; nine.facing = 1;
          this.nineComing = null;
        }
      }
      // el 9 no la saca solo: espera al pase (toque a un compañero o flecha) o al joystick (pick and go).
      // En la touch, si no se pasa, los delanteros montan el maul.
      if (this.jumper && c === this.jumper && !this.maul && this.baseT > 1.4) this.startMaul();
    } else if (holding) {
      const cc = c!;
      // carrera larga: se va frenando según su Resistencia
      cc.runM += Math.hypot(cc.vx, cc.vy) * dt;
      const tired = cc.runMul;
      const speed = cc.maxSpeed * tired * (this.jogT > 0 ? 0.62 : 1) * (this.slowT > 0 ? 0.6 : 1);
      let vy = 0, vx: number;
      const j = this.joy;
      const jOn = !!j && (Math.abs(j.nx) > 0.15 || Math.abs(j.ny) > 0.15);
      if (this.dodgeT > 0) {
        this.dodgeT -= dt; vy = this.dodgeDir * cc.maxSpeed * tired * 1.25;
        vx = Math.sqrt(Math.max(speed * speed * 0.3, speed * speed - vy * vy));
      } else if (jOn) {
        // joystick: arriba/abajo cambia de carril; hacia atrás frena (y hasta recula un poco)
        vy = j!.ny * speed * 0.9;
        const fwd = j!.nx >= -0.2 ? 1 : clamp(1 + (j!.nx + 0.2) * 1.6, -0.3, 1);
        vx = Math.sqrt(Math.max(0, speed * speed - vy * vy)) * fwd;
      } else {
        if (this.steerY !== null) vy = clamp((this.steerY - cc.y) * 3.5, -0.8 * speed, 0.8 * speed);
        else if (this.keys.up) vy = -0.8 * speed;
        else if (this.keys.down) vy = 0.8 * speed;
        vx = Math.sqrt(Math.max(speed * speed * 0.3, speed * speed - vy * vy));
      }
      if (cc.x < 1 && vx < 0) vx = 0;
      cc.steer(vx, vy, dt, 18);
      if (cc.x >= 100) { this.scoreTry(cc); return; }
      if (cc.y < 0 || cc.y > 70) { this.touchOut(cc.x, cc.y < 35 ? 'top' : 'bottom', false); return; }
    }

    // --- apoyos: acompañan al portador sin recular
    const receiver = b.state === 'pass' && b.pass ? b.pass.to : null;
    const ref = holding ? c! : receiver;
    for (const e of m.user) {
      if ((e === c && holding) || !e.canAct || e.state === 'bound' || e === this.nineComing || (this.maul && e.pos === 9)) continue;
      if (b.state === 'air' || b.state === 'loose') { this.chaseKick(e, dt); continue; }
      if (e === receiver) {
        // el receptor frena lo justo para recibir por detrás de donde se soltó el balón (si no, el pase parece adelantado)
        const pf = b.pass!;
        const left = Math.max(0.05, pf.dur - pf.t);
        const maxVx = (pf.sx - 0.5 - e.x) / left;
        e.steer(clamp(Math.min(Math.max(e.vx, e.maxSpeed * 0.6), maxVx), 0, e.maxSpeed), e.vy * 0.85, dt, 14);
        continue;
      }
      if (!ref) { e.moveTo(e.x + 1, e.y, e.maxSpeed * 0.5, dt); continue; }
      this.support(e, ref, dt);
    }

    // --- defensa
    this.updateDefense(dt);

    if (this.maul) this.updateMaul(dt);

    // --- balón en pase / patada
    if (b.state === 'pass') this.updatePass(dt);
    else if (b.state === 'air' || b.state === 'loose') this.updateLooseBall(dt);

    // --- placajes
    // con el balón aún en la base del ruck no se puede placar al 9 (fuera de juego)
    if (this.carrier && b.holder === this.carrier && this.sub === 'live' && !this.atBase && !this.autoPass) {
      const cc = this.carrier;
      for (const d of m.opp) {
        if (!d.canAct) continue;
        if (d.dist(cc.x, cc.y) < 0.9) { this.resolveTackle(d, cc); break; }
      }
    }
  }

  /** Movimiento de un apoyo: va a su sitio; si va por delante, sigue recto más despacio (no recula). */
  private support(e: Ent, ref: Ent, dt: number) {
    // melé o touch: el paquete sigue agarrado/alineado hasta que el 9 saca; solo la primera tripleta se despega
    if (this.atBase && (this.kind === 'scrum' || this.kind === 'lineout') && e.pos <= 8) {
      const p = this.pods[0];
      if (!p || (e !== p.tip && e !== p.inside && e !== p.outside)) { e.steer(0, 0, dt, 10); return; }
    }
    const sp = this.supportSpot(e, ref);
    if (this.atBase) {
      // balón en la base: cada uno a su sitio de la fase, también hacia atrás (nadie en fuera de juego);
      // quien sigue por delante del balón vuelve a toda prisa
      const off = e.x > this.bx - 0.5;
      e.moveTo(sp.x, sp.y, e.maxSpeed * (off ? 0.95 : e.x > sp.x + 0.3 ? 0.8 : 0.96), dt, off ? 24 : 14);
      return;
    }
    // por delante del balón con el portador casi parado: se vuelve a poner detrás (si no, el pase iría adelantado)
    if (e.x > ref.x - 0.2 && ref.vx < 2.5) {
      e.moveTo(sp.x, sp.y, e.maxSpeed * 0.75, dt);
      return;
    }
    const ahead = e.x - sp.x;
    if (ahead > 0) {
      // va por delante de su sitio: sigue recto, más despacio cuanto más adelantado, pero nunca recula
      const k = clamp(1 - ahead / 2, 0.45, 1);
      const vx = clamp(Math.max(0, ref.vx) * k, 0, e.maxSpeed);
      const vy = clamp((sp.y - e.y) * 1.6, -e.maxSpeed * 0.6, e.maxSpeed * 0.6);
      e.steer(vx, vy, dt, 9);
      return;
    }
    const spd = -ahead > 3 ? Math.max(e.maxSpeed * 0.96, ref.maxSpeed * 1.04) : e.maxSpeed * 0.96;
    e.moveTo(sp.x, sp.y, spd, dt);
  }

  /** Sitio de cada compañero respecto al portador: línea plana y escalonada, tripletas y jugada pedida. */
  private supportSpot(e: Ent, ref: Ent): { x: number; y: number } {
    const ps = this.playSpot(e, ref);
    if (ps) return { x: ps.x, y: clamp(ps.y, 1, 69) };
    // con el 9 esperando en la base: la forma de la fase alrededor del ruck
    if (this.atBase) return { x: this.bx + e.offX, y: clamp(this.by + e.offY, 1, 69) };
    // la tripleta apoya a su punta (y a quien reciba de ella) a los hombros
    const pod = this.pods.find((p) => p.tip === e || p.inside === e || p.outside === e);
    if (pod && (ref === pod.tip || ref === pod.inside || ref === pod.outside)) {
      let side = e === pod.inside ? -pod.out : e === pod.outside ? pod.out : 0;
      if (ref !== pod.tip) side = Math.sign(e.y - ref.y) || -pod.out;
      return { x: ref.x - 1.1, y: clamp(ref.y + side * 1.6, 1, 69) };
    }
    const slotY = clamp(this.by + e.offY + (ref.y - this.by) * 0.4, 1, 69);
    const lat = Math.abs(slotY - ref.y);
    let depth: number;
    if (e.pos === 15) depth = 7.5;
    else if (e.pos <= 9) depth = 2.4 + Math.min(2.2, lat * 0.08);
    // tres cuartos: salen escalonados desde el ruck y, al acompañar el pase, se ponen más planos
    // (siempre por detrás del portador; un poco más atrás cuanto más fuera)
    else depth = clamp(1.1 + lat * 0.07, 1.1, 3.2);
    return { x: ref.x - depth, y: slotY };
  }

  /** Líneas de carrera de la jugada pedida. */
  private playSpot(e: Ent, ref: Ent): { x: number; y: number } | null {
    const p = this.play;
    if (!p?.active) return null;
    const s = this.form.side;
    if (p.call === 'cruz' && ref.pos === (p.pair ?? 10)) {
      // cruce: el portador tira hacia fuera y el siguiente (12, o 13 entre los centros) se cruza por detrás hacia dentro
      const crosser = ref.pos === 10 ? 12 : 13;
      if (e.pos === crosser) return { x: ref.x - 1.3, y: ref.y - s * 1.4 };
      if (e.pos === crosser + 1 && e.pos <= 13) return { x: ref.x - 2.6, y: ref.y + s * 6 }; // el de fuera fija a su par
    }
    if (p.call === 'sombra' && ref.pos === 10) {
      // el 13 se lanza por delante del 12 (señuelo, plano); el 12, por detrás y por fuera, recibe
      if (e.pos === 13) return { x: ref.x - 0.7, y: ref.y + s * 3.2 };
      if (e.pos === 12) return { x: ref.x - 2.8, y: ref.y + s * 6.8 };
    }
    if (p.call === 'zaguero') {
      if (ref.pos === 10 && e.pos === 15) return { x: ref.x - 4.2, y: ref.y + s * 9.5 };
      if (ref.pos === 12 && e.pos === 15) return { x: ref.x - 1.6, y: ref.y + s * 3.8 }; // entre los centros
      if (ref.pos === 12 && e.pos === 13) return { x: ref.x - 2.8, y: ref.y + s * 9 };
    }
    if (p.call === 'negro' && e.pos === 10) {
      const tip = this.pods[0]?.tip;
      if (tip && ref === tip) return { x: ref.x - 2.8, y: ref.y + s * 0.9 }; // en la sombra de la punta
    }
    return null;
  }

  /** A quién le toca recibir según la jugada pedida. */
  private designated(): Ent | null {
    const c = this.carrier;
    const p = this.play;
    if (!c || !p?.active) return null;
    const get = (n: number) => this.m.user.find((e) => e.pos === n && e.canAct && e.state !== 'bound') || null;
    if (c.pos === 9) return isPodPlay(p.call) ? (this.pods[0]?.tip ?? null) : get(10);
    if (c.pos === 10) return p.call === 'cruz' || p.call === 'sombra' || p.call === 'zaguero' || p.call === 'heineken' ? get(12) : null;
    if (c.pos === 12) return p.call === 'zaguero' ? get(15) : p.call === 'cruz' && p.pair === 12 ? get(13) : p.call === 'heineken' ? (get(13) || this.openWing(c)) : null;
    if ((c.pos === 13 || c.pos === 15) && p.call === 'heineken') return this.openWing(c);
    return null;
  }

  /** La punta de la tripleta: rojo (al de fuera), negro (por detrás al 10) o, si la puede perder, se choca. */
  private podCall(tip: Ent, pod: Pod) {
    const m = this.m;
    const p = this.play;
    const call: PlayCall = p?.active && isPodPlay(p.call) ? p.call : 'rojo';
    if (p?.active && isPodPlay(p.call)) p.active = false;
    const danger = m.opp.some((d) => d.canAct && d.dist(tip.x, tip.y) < 2.3 && d.x > tip.x - 0.6);
    if (danger) { m.float('¡SE CHOCA!', tip.x, tip.y, '#FFD54F'); return; }
    let to: Ent | null = null;
    if (call === 'negro') {
      const ten = m.user.find((e) => e.pos === 10 && e.canAct);
      if (ten && !this.isForward(tip, ten) && ten.dist(tip.x, tip.y) < 14) to = ten;
    }
    if (!to) to = [pod.outside, pod.inside].find((e) => !!e && e.canAct && !this.isForward(tip, e) && e.dist(tip.x, tip.y) < 8) || null;
    if (!to) { m.float('¡SE CHOCA!', tip.x, tip.y, '#FFD54F'); return; }
    const used: PlayCall = to.pos === 10 ? 'negro' : 'rojo';
    m.float(playLabel(used, this.gqj), tip.x, tip.y, used === 'negro' ? '#DDDDDD' : '#FF5252');
    this.pass(to);
  }

  private updateDefense(dt: number) {
    const m = this.m;
    const b = m.ball;
    const L = this.L;
    const mul = 0.84 + L * 0.026;
    if (this.reactT > 0 || this.atBase) {
      if (!this.atBase) this.reactT -= dt;
      for (const d of m.opp) {
        if (!d.canAct) continue;
        const t = this.form.targets.get(d);
        if (t) d.moveTo(t.x, t.y, d.maxSpeed * 0.6, dt);
      }
      return;
    }
    const target = this.carrier && b.holder === this.carrier ? this.carrier : null;
    const focusX = target ? target.x : (this.kickLand?.x ?? b.x);
    const focusY = target ? target.y : (this.kickLand?.y ?? b.y);
    this.chaseT -= dt;
    if (this.chaseT <= 0) {
      this.chaseT = 0.2;
      this.remark();
      const n = L >= 8 ? 2 : 1;
      const near = m.opp.filter((d) => d.canAct).sort((a, c) => a.dist(focusX, focusY) - c.dist(focusX, focusY));
      // 1 contra 1: placa primero el defensor que marca al portador; los demás siguen a su hombre
      const own = target ? m.opp.find((d) => d.canAct && d.mark === target && d.dist(target.x, target.y) < 14) : undefined;
      const extra = b.state === 'air' || b.state === 'loose' ? n + 1 : n;
      this.chasers = own ? [own, ...near.filter((d) => d !== own).slice(0, extra - 1)] : near.slice(0, extra);
    }
    const lineSpeed = 1.8 + L * 0.32;
    for (const d of m.opp) {
      if (!d.canAct) continue;
      const sp = d.maxSpeed * mul;
      if (b.state === 'air' || b.state === 'loose') {
        if (this.chasers.includes(d) || d.pos === 15 || d.pos === 11 || d.pos === 14) {
          d.moveTo(b.state === 'air' && this.kickLand ? this.kickLand.x : b.x, b.state === 'air' && this.kickLand ? this.kickLand.y : b.y, sp, dt);
        } else d.moveTo(Math.max(d.x, b.x + 6), d.y + (b.y - d.y) * 0.2, sp * 0.7, dt);
        continue;
      }
      if (b.state === 'pass' && b.pass) {
        // la defensa se desliza hacia el receptor
        const r = b.pass.to;
        if (d.mark === r || this.chasers.includes(d)) { d.moveTo(r.x + 0.8, r.y, sp, dt); continue; }
      }
      if (!target) { d.moveTo(d.x, d.y, sp * 0.3, dt); continue; }
      if (this.chasers.includes(d)) {
        const t = clamp(d.dist(target.x, target.y) / sp, 0, 0.7);
        d.moveTo(target.x + target.vx * t, target.y + target.vy * t, sp, dt);
      } else if (d.pos === 15) {
        // zaguero: si rompen la línea (o el balón ya está cerca) sale a placar con ángulo de cierre
        const beaten = !m.opp.some((o) => o !== d && o.canAct && o.x > target.x + 0.3 && Math.abs(o.y - target.y) < 10);
        if (beaten || d.x - target.x < 16) {
          const t = clamp(d.dist(target.x, target.y) / (sp * 1.05), 0, 1.0);
          d.moveTo(target.x + target.vx * t, target.y + target.vy * t, sp * 1.05, dt);
        } else {
          d.moveTo(Math.min(108, Math.max(target.x + 13, d.x - 3)), target.y * 0.65 + 35 * 0.35, sp * 0.85, dt);
        }
      } else if (d.mark && d.mark.canAct) {
        const mk = this.lureFor(d) ?? d.mark;
        const near = d.dist(target.x, target.y) < 10;
        // frente a su hombre, cerrando por dentro (hacia el balón) y subiendo para placarle si recibe
        const gapX = clamp(mk.dist(target.x, target.y) * 0.12, 1.2, 3.5);
        const tx = Math.max(mk.x + gapX, target.x - 2);
        const ty = mk.y + Math.sign(target.y - mk.y) * 0.8;
        d.moveTo(tx, ty, near ? sp : Math.min(sp, lineSpeed), dt);
      } else {
        d.moveTo(target.x + 3, target.y + (d.y - target.y) * 0.8, sp * 0.8, dt);
      }
    }
  }

  /**
   * Señuelo de la jugada: en la sombra, quien marca al 12 puede irse con el 13 que se lanza; en la cruz, quien marca al que se cruza sigue al portador. Cuanto mejor es la defensa, menos muerde.
   */
  private lureFor(d: Ent): Ent | null {
    const p = this.play;
    if (!p?.active || (p.call !== 'cruz' && p.call !== 'sombra')) return null;
    if (!this.bite || this.bite.play !== p) {
      const m = this.m;
      const get = (n: number) => m.user.find((e) => e.pos === n && e.canAct) ?? null;
      const pair = p.pair ?? 10;
      const decoy = p.call === 'sombra' ? get(13) : get(pair);
      const target = p.call === 'sombra' ? get(12) : get(pair === 10 ? 12 : 13);
      const set = new Set<Ent>();
      if (decoy && target) {
        const chance = clamp(0.92 - this.L * 0.05, 0.4, 0.85);
        for (const o of m.opp) if (o.mark === target && m.rng.chance(chance)) set.add(o);
      }
      this.bite = { play: p, decoy, set };
    }
    const dc = this.bite.decoy;
    return this.bite.set.has(d) && dc && dc.canAct ? dc : null;
  }

  /** Reasigna marcas 1 contra 1: quien pierde a su hombre (placado, caído) coge al atacante libre más cercano. */
  private remark() {
    const m = this.m;
    const free = m.user.filter((a) => a.canAct && !m.opp.some((d) => d.canAct && d.mark === a));
    for (const d of m.opp) {
      if (!d.canAct || d.pos === 15) continue;
      if (d.mark && d.mark.canAct) continue;
      free.sort((a, c) => d.dist(a.x, a.y) - d.dist(c.x, c.y));
      const a = free.shift();
      d.mark = a || null;
    }
  }

  private resolveTackle(d: Ent, c: Ent) {
    const m = this.m;
    const rng = m.rng;
    if (this.evadeT > 0) {
      const p = clamp(0.66 + (c.attr.speed - d.attr.tackling) * 0.04 - (this.L - 5) * 0.015, 0.35, 0.92);
      if (rng.chance(p)) {
        d.state = 'stunned'; d.timer = 0.9;
        m.float('¡FINTA!', c.x, c.y, '#7CFC6A');
        m.log.dodges++;
        sfx.dodge();
        return;
      }
    }
    const pT = clamp(0.6 + (d.attr.tackling - c.attr.strength) * 0.05 + (this.L - 5) * 0.025 - (c.attr.speed - 6) * 0.015, 0.22, 0.93);
    if (rng.chance(pT)) {
      c.state = 'down'; c.timer = 2.3; c.vx *= 0.3;
      d.state = 'down'; d.timer = 0.9;
      sfx.tackle();
      const gain = Math.round(c.x - this.carryStart);
      if (gain >= 3) m.float(`+${gain}M`, c.x, c.y, '#FFD54F');
      m.log.tackled++;
      if (c.x < 40) m.log.tackledOwnHalf++;
      this.loseCarrier();
      this.startRuck(c, d);
    } else {
      d.state = 'stunned'; d.timer = 1.0;
      this.slowT = 0.35;
      m.float('¡PLACAJE ROTO!', c.x, c.y, '#7CFC6A');
      m.log.brokenTackles++;
      sfx.dodge();
      crowd.roar(0.5);
    }
  }

  // ------------------------------------------------------------------ ruck
  private startRuck(tackled: Ent, tackler: Ent) {
    const m = this.m;
    const x = tackled.x, y = tackled.y;
    this.sub = 'ruck';
    // la jugada en marcha se acaba aquí (la de la línea que iba detrás de un rojo sale de este ruck)
    this.play = null; this.podAuto = null; this.autoPass = null; this.drag = null; this.steerY = null;
    m.ball.holder = tackled; m.ball.state = 'held';
    // el placador se queda en el suelo, en el ruck
    tackler.timer = Math.max(tackler.timer, RUCK_T + 0.4);
    // al ruck solo entra uno de cada equipo (además del placador y el placado)
    const attRun = m.user.filter((e) => e !== tackled && e.canAct && e.pos !== 9).sort((a, b) => a.dist(x, y) - b.dist(x, y)).slice(0, 1);
    const defRun = m.opp.filter((e) => e !== tackler && e.canAct).sort((a, b) => a.dist(x, y) - b.dist(x, y)).slice(0, 1);
    // los demás se colocan ya para la fase siguiente (la misma forma que tendrán al salir el balón)
    const form = formation(m.user, m.opp, x, y, 1, 'ruck', m.lastSide);
    // primer ruck de la posesión: primero se gana el ruck y luego se eligen las dos jugadas (tripleta y línea)
    if (this.rucks === 0) this.thenPlay = null;
    this.ruck = {
      t: 0, x, y, attFirst: null, defFirst: null, boost: 0, attRun, defRun, tackled, tackler, power: 0.55, taps: 0, flash: 0,
      form, choose: null, picked: null,
    };
  }

  /** Botones del panel de jugadas del primer ruck. */
  menuOpen() { return this.sub === 'ruck' && !!this.ruck?.choose; }

  /** Ayudas de controles en pantalla (Ajustes > Mostrar controles; de serie, apagadas). */
  get hints() { return this.m.cfg.settings.showHints; }

  private buildChoice() {
    if (this.choiceBtns.length) return;
    const w = 58, gap = 4, x0 = CH.x + 72;
    POD_PLAYS.forEach((call, i) => this.choiceBtns.push({ call, row: 0, b: { id: call, x: x0 + i * (w + gap), y: CH.y + 17, w, h: 18, label: playLabel(call, this.gqj) } }));
    LINE_PLAYS.forEach((call, i) => this.choiceBtns.push({ call, row: 1, b: { id: call, x: x0 + i * (w + gap), y: CH.y + 43, w, h: 18, label: playLabel(call, this.gqj) } }));
  }

  /** Cierra la elección del primer ruck (lo que falte, las últimas elegidas) y sale el balón. */
  private closeChoice() {
    const r = this.ruck;
    const ch = r?.choose;
    if (!r || !ch) return;
    const m = this.m;
    // si solo se elige la de la tripleta, la de la línea es la de serie (HEINEKEN); si no se toca nada, las últimas
    const pod = ch.pod ?? m.podCall, line = ch.line ?? (ch.pod ? DEFAULT_LINE : m.lineCall);
    m.podCall = pod; m.lineCall = line;
    r.picked = { pod, line };
    r.choose = null;
    m.playsChosen++;
    m.float(`${playLabel(pod, this.gqj)} > ${playLabel(line, this.gqj)}`, r.x - 2, r.y + 4, '#FFD54F');
    sfx.click();
    if (r.won) this.releaseRuck(r);
  }

  /** Ruck ganado: el 9 saca con la jugada elegida (o la que iba detrás de un rojo). */
  private releaseRuck(r: Ruck) {
    this.sub = 'dead';
    this.ruck = null;
    const next: UserBallOpts = { rucks: this.rucks + 1 };
    if (r.picked) { next.play = r.picked.pod; next.then = r.picked.line; }
    else if (this.thenPlay) next.play = this.thenPlay;
    this.m.userBall(r.x, r.y, 'ruck', false, next);
  }

  private choiceTap(x: number, y: number) {
    const ch = this.ruck?.choose;
    if (!ch) return;
    for (const cb of this.choiceBtns) {
      if (!hit(cb.b, x, y, 3)) continue;
      if (cb.row === 0) ch.pod = cb.call; else ch.line = cb.call;
      sfx.click();
      if (ch.pod && ch.line) this.closeChoice();
      return;
    }
  }

  private updateRuck(dt: number) {
    const m = this.m;
    const r = this.ruck!;
    if (r.choose) {
      // ruck ganado, eligiendo jugadas: el balón espera en la base (los del suelo siguen en el suelo) y los demás se colocan
      r.choose.t += dt;
      for (const e of [r.tackled, r.tackler]) if (e.state === 'down') e.timer += dt;
      if (r.choose.t >= CHOOSE_T) this.closeChoice();
    } else r.t += dt;
    r.boost = Math.max(0, r.boost - dt * 0.5);
    const mul = 0.84 + this.L * 0.026;
    r.attRun.forEach((e) => {
      if (!e.canAct) return;
      e.moveTo(r.x - 0.7, r.y, e.maxSpeed * (1 + r.boost), dt);
      if (r.attFirst === null && e.dist(r.x - 0.7, r.y) < 1.4) r.attFirst = r.t;
    });
    r.defRun.forEach((e) => {
      if (!e.canAct || r.t < 0.2) return; // la defensa debe entrar por la puerta
      e.moveTo(r.x + 0.7, r.y, e.maxSpeed * mul * 0.85, dt);
      if (r.defFirst === null && e.dist(r.x + 0.7, r.y) < 1.4) r.defFirst = r.t;
    });
    // el medio melé va a la base del ruck para sacar en cuanto se gane
    const nine = m.user.find((e) => e.pos === 9 && e.canAct && e !== r.tackled);
    if (nine) nine.moveTo(r.x - 1.3, r.y, nine.maxSpeed * 1.3, dt, 24);
    // el resto no entra al ruck: se coloca para la fase siguiente, detrás del balón. El que se ha quedado
    // por delante (fuera de juego) frena en seco y vuelve a toda prisa; los demás van a su sitio a buen ritmo.
    for (const e of m.user) {
      if (e === nine || !e.canAct || r.attRun.includes(e) || e === r.tackled) continue;
      const t = r.form.targets.get(e);
      if (!t) { e.steer(0, 0, dt, 6); continue; }
      const off = e.x > r.x - 0.5;
      e.moveTo(t.x, t.y, e.maxSpeed * (off ? 0.95 : e.x > t.x + 0.4 ? 0.8 : 0.9), dt, off ? 24 : 14);
    }
    // la defensa se alinea delante del ruck
    for (const e of m.opp) {
      if (!e.canAct || r.defRun.includes(e)) continue;
      const t = r.form.targets.get(e);
      if (!t) { e.steer(0, 0, dt, 6); continue; }
      e.moveTo(t.x, t.y, e.maxSpeed * mul * 0.8, dt);
    }
    if (r.choose) return;

    // Pulso (el ruck dura la mitad que antes, así que todo va al doble)
    r.flash = Math.max(0, r.flash - dt * 4);
    const L = this.L;
    const defIn = r.defFirst !== null ? 1 : 0.35;
    const attIn = r.attFirst !== null ? 1 : 0;
    const jackal = r.defRun[0];
    const jk = jackal ? ((jackal.attr.tackling + jackal.attr.strength) / 2 - r.tackled.attr.strength) * 0.01 : 0;
    r.power = clamp(r.power - (0.05 + L * 0.016 + jk) * 2 * defIn * dt + 0.09 * attIn * dt, 0, 1);
    if (r.t < RUCK_T) return;

    // Resolución del ruck
    const rng = m.rng;
    const p = r.power;
    const pTurn = p >= 0.5 ? 0 : p < 0.3 ? 0.75 : 0.25;
    const defWins = p < 0.5;
    const pPenFor = p >= 0.75 ? 0.06 : 0.02;
    const pPenAgainst = defWins ? 0.3 : 0.005;
    const roll = rng.next();
    this.sub = 'dead';
    this.ruck = null;
    if (roll < pPenFor) {
      this.endPlay(0.4, () => { sfx.whistle(); m.penalty(r.x, r.y, 'Fuera de juego en el ruck'); });
    } else if (roll < pPenFor + pPenAgainst) {
      m.log.rucksLost++; m.log.penaltiesConceded++;
      this.endPlay(0.4, () => {
        sfx.whistle();
        m.stats.turnoversLost++;
        m.banner('GOLPE EN CONTRA', 'No soltar el balón', 1.4, '#FF7043', () => m.oppBall(r.x, 'penalty', true));
      });
    } else if (rng.chance(pTurn)) {
      m.stats.turnoversLost++;
      m.log.rucksLost++;
      sfx.bad();
      this.endPlay(0.2, () => m.banner('¡BALÓN PERDIDO!', `Jackal de ${shortName(r.defRun[0]?.p ?? r.tackled.p)}`, 1.3, '#FF7043', () => m.oppBall(r.x, 'turnover')));
    } else {
      m.phase++;
      m.log.rucksWon++;
      if (this.rucks === 0 && !this.m.noPlays) {
        // primer ruck de la posesión, ganado: ahora se eligen las dos jugadas (el reloj se para) y luego sale
        this.sub = 'ruck';
        this.ruck = r;
        r.won = true;
        r.choose = { pod: null, line: null, t: 0 };
        this.buildChoice();
        sfx.good();
        return;
      }
      // rucks siguientes: sale la jugada de la línea que iba detrás de un rojo (si la hay)
      this.releaseRuck(r);
    }
  }

  private endPlay(delay: number, cb: () => void) {
    this.sub = 'dead';
    this.deadT = delay;
    this.deadCb = cb;
    this.m.timeScale = 1;
    this.kickAim = false;
    this.podAuto = null; this.autoPass = null;
  }

  // ------------------------------------------------------------------ pase
  pass(target: Ent, toBase = false) {
    const m = this.m;
    const c = this.carrier;
    const b = m.ball;
    if (!c || b.holder !== c || b.state !== 'held' || target === c || !target.canAct || this.sub !== 'live') return;
    const dist = c.dist(target.x, target.y);
    if (dist > 30) { m.float('MUY LEJOS', c.x, c.y, '#FFD54F'); return; }
    // desde el saltador de la touch (o el maul) el balón va primero al 9, y el 9 se la da a quien se ha pedido
    if (this.jumper && c === this.jumper) {
      const nine = m.user.find((e) => e.pos === 9 && e.canAct);
      if (nine && target !== nine) {
        this.afterBase = target;
        if (this.maul) m.float('¡SALE DEL MAUL!', c.x, c.y, '#FFD54F');
        this.pass(nine, true);
        return;
      }
      if (nine && target === nine) toBase = true;
    }
    const forward = this.isForward(c, target);
    if (forward && m.cfg.settings.forwardPassRule === 'block') {
      m.float('¡ADELANTADO!', c.x, c.y, '#FF5252');
      m.log.forwardPasses++;
      sfx.bad();
      return;
    }
    this.release();
    this.loseCarrier();
    this.podAuto = null; this.autoPass = null;
    // tripleta -> línea: en cuanto el balón va al 10 arranca la jugada de la línea que iba encadenada
    if (target.pos === 10 && this.thenPlay) { this.play = { call: this.thenPlay, active: true, pair: 10 }; this.thenPlay = null; }
    this.lastPasser = c;
    m.log.passes++;
    if (forward) m.log.forwardPasses++;
    b.state = 'pass';
    b.holder = null;
    b.pass = { from: c, to: target, t: 0, dur: clamp(dist / 17, 0.14, 0.9), sx: b.x, sy: b.y, forward, toBase };
    this.passChecked.clear();
    this.jogT = 0;
    this.steerY = null;
    sfx.pass();
  }

  private updatePass(dt: number) {
    const m = this.m;
    const b = m.ball;
    const pf = b.pass!;
    pf.t += dt;
    const k = Math.min(1, pf.t / pf.dur);
    b.x = pf.sx + (pf.to.x + pf.to.facing * 0.2 - pf.sx) * k;
    b.y = pf.sy + (pf.to.y - pf.sy) * k;
    b.z = 0.9 + Math.sin(k * Math.PI) * Math.min(1.6, pf.dur * 2.4);
    // Intercepción
    for (const d of m.opp) {
      if (!d.canAct || this.passChecked.has(d)) continue;
      if (Math.hypot(d.x - b.x, d.y - b.y) < 1.0 && b.z < 2.2) {
        this.passChecked.add(d);
        if (m.rng.chance(clamp(0.1 + (this.L - 5) * 0.025 + (d.attr.catching - 5) * 0.02, 0.04, 0.35))) {
          b.state = 'held'; b.holder = d;
          m.stats.turnoversLost++;
          sfx.bad();
          m.float('¡INTERCEPTADO!', d.x, d.y, '#FF5252');
          m.log.intercepts++;
          this.endPlay(0.5, () => m.oppBall(d.x, 'intercept'));
          return;
        }
      }
    }
    if (k < 1) return;
    const r = pf.to;
    if (pf.forward) {
      sfx.whistle();
      b.state = 'loose'; b.vx = 2; b.vy = 0; b.vz = 0; b.z = 0.3;
      m.float('¡ADELANTADO!', r.x, r.y, '#FF5252');
      this.endPlay(0.6, () => m.banner('¡PASE ADELANTADO!', `${shortName(r.p)} estaba por delante del pasador · melé rival`, 1.6, '#FF7043', () => m.scrum(b.x, b.y, false)));
      return;
    }
    const pressure = m.opp.some((d) => d.canAct && d.dist(r.x, r.y) < 2.2);
    const dist = Math.hypot(pf.sx - r.x, pf.sy - r.y);
    const pDrop = (0.01 + (dist / 28) * 0.06 * (((11 - pf.from.attr.passing) + (11 - r.attr.catching)) / 6) + (pressure ? 0.05 : 0)) * m.wfx.drop;
    if (!r.canAct || m.rng.chance(pDrop)) {
      // Avant: se le cae al receptor
      sfx.whistle();
      b.state = 'loose'; b.holder = null; b.vx = 3; b.vy = m.rng.range(-1, 1); b.vz = 1.5; b.z = 0.8;
      m.float('¡AVANT!', r.x, r.y, '#FF5252');
      m.log.passDrops++;
      const n = shortName(r.p);
      m.log.dropsBy[n] = (m.log.dropsBy[n] || 0) + 1;
      m.say('¡Pero agárrala, hombre!');
      this.endPlay(0.8, () => m.banner('AVANT', `Se le cae a ${n} · melé rival`, 1.3, '#FF7043', () => m.scrum(b.x, b.y, false)));
      return;
    }
    this.setCarrier(r);
    if (pf.toBase) {
      this.atBase = true; this.baseT = 0;
      // pase pedido desde el saltador o el maul: el 9 la abre en cuanto la tiene
      const to = this.afterBase;
      this.afterBase = null;
      if (to && to !== r && to.canAct) this.autoPass = { to, t: 0.15, toBase: false };
    }
  }

  // ------------------------------------------------------------------ patada
  private executeKick(tx: number, ty: number) {
    const m = this.m;
    const c = this.carrier;
    const b = m.ball;
    if (!c || b.holder !== c) return;
    const rng = m.rng;
    const k = c.attr.kicking;
    let dx = tx - c.x, dy = ty - c.y;
    let dist = Math.hypot(dx, dy);
    const maxD = 22 + k * 4.4;
    if (dist > maxD) { dx *= maxD / dist; dy *= maxD / dist; dist = maxD; }
    if (dist < 3) return;
    m.log.kicks++;
    m.log.kickMetres += Math.max(0, dx);
    const ang = Math.atan2(dy, dx) + rng.normal(0, Math.max(0.02, 0.11 - k * 0.008));
    const d2 = Math.max(4, dist + rng.normal(0, dist * Math.max(0.03, 0.12 - k * 0.008)));
    const grubber = dist < 14;
    const T = grubber ? 0.45 + dist / 32 : 1.0 + d2 / 26;
    this.release();
    this.loseCarrier();
    this.play = null; this.podAuto = null;
    b.state = 'air'; b.holder = null;
    b.x = c.x + 0.4; b.y = c.y; b.z = 0.5;
    b.vx = (Math.cos(ang) * d2) / T; b.vy = (Math.sin(ang) * d2) / T; b.vz = (G * T) / 2 - 0.5 / T;
    b.bounces = 0; b.kickedBy = c; b.crossedPosts = false; b.airTime = 0;
    this.kickLand = { x: c.x + Math.cos(ang) * d2, y: c.y + Math.sin(ang) * d2 };
    this.kickX = c.x; this.kickY = c.y;
    this.lastBallX = b.x;
    this.looseT = 0;
    for (const e of m.user) if (e !== c && e.x > c.x) e.offsideHold = 2.5;
    c.offsideHold = 0;
    sfx.kick();
    this.kickAim = false; this.aiming = false; this.aim = null;
    m.timeScale = 1;
  }

  private chaseKick(e: Ent, dt: number) {
    const b = this.m.ball;
    if (e.offsideHold > 0) { e.moveTo(Math.min(e.x, this.kickX - 1), e.y, e.maxSpeed * 0.5, dt); return; }
    const target = b.state === 'air' && this.kickLand ? this.kickLand : b;
    const rank = this.m.user.filter((o) => o.canAct && o.offsideHold <= 0).sort((a, c) => a.dist(target.x, target.y) - c.dist(target.x, target.y)).indexOf(e);
    if (rank < 4) e.moveTo(target.x, target.y, e.maxSpeed, dt);
    else e.moveTo(Math.min(e.x + 2, target.x - 6), e.y + (target.y - e.y) * 0.2, e.maxSpeed * 0.7, dt);
  }

  private updateLooseBall(dt: number) {
    const m = this.m;
    const b = m.ball;
    const rng = m.rng;
    const prevX = b.x;
    b.airTime += dt;
    this.looseT += dt;
    b.vz -= G * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    // Drop / patada entre palos
    if (b.bounces === 0 && !b.crossedPosts && prevX < 100 && b.x >= 100 && b.state === 'air') {
      b.crossedPosts = true;
      if (Math.abs(b.y - 35) < POST_HALF && b.z > CROSSBAR) {
        m.addScore(0, 3, 'drop');
        sfx.whistle(); sfx.cheer();
        m.celebrate(0);
        this.endPlay(0.6, () => m.banner('¡DROP!', `${this.m.cfg.userTeam.teamId} ${m.score[0]} - ${m.score[1]}`, 2.0, '#FFD54F', () => m.restart(1)));
        return;
      }
    }
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < -1.4) {
        // Bote ovalado irregular
        b.bounces++;
        const h = Math.hypot(b.vx, b.vy);
        const steep = Math.abs(b.vz) / Math.max(0.1, h);
        let dev = rng.normal(0, 0.5);
        if (rng.chance(0.22)) dev += (rng.chance(0.5) ? 1 : -1) * rng.range(0.9, 2.0);
        const ang = Math.atan2(b.vy, b.vx) + dev;
        let nh = h * rng.range(0.25, 0.7) * (steep > 1.2 ? 0.6 : 1);
        let nvz = -b.vz * rng.range(0.22, 0.6);
        if (rng.chance(0.15)) { nvz = -b.vz * 0.75; nh *= 0.3; } // se levanta
        b.vx = Math.cos(ang) * nh; b.vy = Math.sin(ang) * nh; b.vz = nvz;
        b.state = 'loose';
        sfx.beat();
      } else {
        b.vz = 0;
        const h = Math.hypot(b.vx, b.vy);
        if (h > 0) { const nh = Math.max(0, h - 3.2 * dt); b.vx *= nh / h; b.vy *= nh / h; }
        b.state = 'loose';
      }
    }
    // Fuera / muerto. Patada nuestra a touch:
    //  - desde dentro de nuestra 22, o si bota antes de salir: touch rival donde sale (es legal y se gana terreno);
    //  - directa a touch desde fuera de nuestra 22: touch rival a la altura desde donde se pateó;
    //  - 50:22 (desde nuestro campo, bota dentro y sale pasada su 22): la sacamos nosotros.
    if (b.y < 0 || b.y > 70) {
      const side = b.y < 35 ? 'top' : 'bottom';
      sfx.whistle();
      const ours = b.kickedBy?.team === 0;
      if (ours && b.bounces === 0 && this.kickX > 22) {
        const lx = clamp(Math.min(this.kickX, b.x), 5, 95);
        m.flagUp = 2;
        this.endPlay(0.5, () => m.banner('¡DIRECTA A TOUCH!', 'Fuera de tu 22: touch rival desde donde pateaste', 1.6, '#FF7043', () => m.lineout(lx, side, false)));
        return;
      }
      if (ours && b.bounces > 0 && this.kickX < 50 && b.x > 78) {
        sfx.cheer();
        this.endPlay(0.5, () => m.banner('¡50:22!', 'Touch para nosotros', 1.6, '#7CFC6A', () => m.lineout(clamp(b.x, 5, 95), side, true)));
        return;
      }
      const sub = ours && b.bounces === 0 ? 'Desde tu 22: touch rival donde sale' : 'Saque de lateral rival';
      this.endPlay(0.5, () => m.banner('TOUCH', sub, 1.2, '#FFFFFF', () => m.lineout(clamp(b.x, 5, 95), side, false)));
      return;
    }
    if (b.x > 110) {
      sfx.whistle();
      this.endPlay(0.5, () => m.banner('BALÓN MUERTO', 'Saque de 22 rival', 1.2, '#FFFFFF', () => m.dropOut(1)));
      return;
    }
    if (b.x < -10) { this.endPlay(0.5, () => m.scrum(5, b.y, false)); return; }

    // Recogida
    this.gatherT -= dt;
    if (this.gatherT > 0) return;
    this.gatherT = 0.1;
    if (b.z > 2.6) return;
    // nadie la coge al salir del pie (ni el pateador ni el compañero de al lado)
    if (b.bounces === 0 && (b.airTime < 0.45 || Math.hypot(b.x - this.kickX, b.y - this.kickY) < 4.5)) return;
    // los nuestros, en el aire, solo cuando ya baja
    const cands = m.all.filter((e) => e.canAct && (e.team === 1 || (e.offsideHold <= 0 && (b.bounces > 0 || b.vz < 0))) && Math.hypot(e.x - b.x, e.y - b.y) < 1.15)
      .sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
    const e = cands[0];
    if (!e && this.looseT > 7) {
      const n = m.all.filter((x) => x.canAct).sort((a, c) => a.dist(b.x, b.y) - c.dist(b.x, b.y))[0];
      if (n) { n.x = b.x; n.y = b.y; }
      return;
    }
    if (!e) return;
    const air = b.z > 0.4;
    const p0 = air ? 0.5 + e.attr.catching * 0.045 : 0.45 + e.attr.catching * 0.04;
    const p = 1 - (1 - Math.min(0.98, p0)) * m.wfx.drop; // lluvia/nieve: más fallos
    if (rng.chance(p)) {
      if (e.team === 0) {
        if (b.x >= 100) { this.setCarrier(e); this.scoreTry(e); return; }
        this.setCarrier(e);
        this.kickLand = null;
        this.bx = e.x; this.by = e.y;
        for (const o of m.user) { if (o !== e) { o.offY = clamp(o.y - e.y, -30, 30); o.offsideHold = 0; } }
        m.float('¡RECOGIDA!', e.x, e.y, '#7CFC6A');
        sfx.good();
      } else {
        b.state = 'held'; b.holder = e;
        if (b.x >= 100) {
          sfx.whistle();
          this.endPlay(0.6, () => m.banner('BALÓN POSADO', 'Saque de 22 rival', 1.2, '#FFFFFF', () => m.dropOut(1)));
        } else {
          m.stats.turnoversLost++;
          this.endPlay(0.4, () => m.oppBall(b.x, 'kickcatch', false, { continuous: true, y: e.y, carrier: e }));
        }
      }
    } else if (air && rng.chance(0.45)) {
      sfx.whistle();
      b.vx = (e.team === 0 ? 1 : -1) * 2; b.vz = 1;
      m.float('¡AVANT!', e.x, e.y, '#FF5252');
      if (e.team === 0) { m.log.handling++; const n = shortName(e.p); m.log.dropsBy[n] = (m.log.dropsBy[n] || 0) + 1; }
      if (e.team === 0) this.endPlay(0.6, () => m.scrum(b.x, b.y, false));
      else { m.say('¡Toma ya! ¡Avant suyo!'); this.endPlay(0.6, () => m.scrum(b.x, b.y, true)); }
    } else {
      b.vx = rng.range(-3, 3); b.vy = rng.range(-3, 3); b.vz = rng.range(0.5, 2); b.state = 'loose';
    }
  }

  // ------------------------------------------------------------------ eventos
  private scoreTry(c: Ent) {
    const m = this.m;
    this.loseCarrier();
    const x = c.x, y = c.y;
    c.vx = 0; c.vy = 0;
    this.sub = 'dead';
    this.deadT = 99;
    m.ball.holder = c; m.ball.state = 'held';
    m.userTry(c, x, y);
  }

  private touchOut(x: number, side: 'top' | 'bottom', userThrow: boolean) {
    const m = this.m;
    sfx.whistle();
    this.loseCarrier();
    m.flagUp = 2;
    this.endPlay(0.5, () => m.banner('¡EN TOUCH!', 'Saque de lateral rival', 1.1, '#FFFFFF', () => m.lineout(x, side, userThrow)));
  }

  private dodge(dir: number) {
    if (this.dodgeCd > 0 || !this.carrier) return;
    this.dodgeDir = dir;
    this.dodgeT = 0.22;
    this.evadeT = 0.38;
    this.dodgeCd = 0.75;
    sfx.dodge();
  }

  // ------------------------------------------------------------------ input
  private screenOf(e: Ent) { return this.m.toScreen(e.x, e.y); }

  private pickTeammate(x: number, y: number): Ent | null {
    let best: Ent | null = null, bd = 18;
    for (const e of this.m.user) {
      if (e === this.carrier || !e.canAct) continue;
      const s = this.screenOf(e);
      const d = Math.hypot(s.sx - x, s.sy - e.sprite.h / 2 - y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  private inJoy(x: number, y: number) { return Math.hypot(x - JOY.x, y - JOY.y) < JOY.r + 22; }

  private setJoy(x: number, y: number) {
    const j = this.joy;
    if (!j) return;
    let dx = (x - JOY.x) / JOY.r, dy = (y - JOY.y) / JOY.r;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    j.nx = dx; j.ny = dy;
    if (Math.hypot(dx, dy) > 0.3) this.release();
  }

  private get holding() { return this.sub === 'live' && !!this.carrier && this.m.ball.holder === this.carrier; }

  pointerDown(x: number, y: number, id = 0) {
    const m = this.m;
    // joystick (también con la patada armada: ese lado de la pantalla no apunta)
    if (this.sub === 'live' && this.inJoy(x, y)) {
      if (!this.joy) { this.joy = { id, nx: 0, ny: 0 }; this.setJoy(x, y); }
      return;
    }
    if (this.holding && !this.kickAim) {
      for (const [btn, side] of [[this.passL, -1], [this.passR, 1]] as const) {
        if (hit(btn, x, y)) {
          this.podAuto = null;
          const t = this.bestOption(side);
          if (t) this.pass(t); else sfx.bad();
          return;
        }
      }
    }
    if (hit(this.kickBtn, x, y)) {
      if (this.holding) {
        this.kickAim = !this.kickAim;
        m.timeScale = this.kickAim ? 0.5 : 1;
        this.aim = null;
        this.podAuto = null;
        sfx.click();
      }
      return;
    }
    if (this.sub === 'ruck' && this.ruck) {
      if (this.ruck.choose) this.choiceTap(x, y); else this.ruckTap();
      return;
    }
    if (this.sub !== 'live') return;
    if (this.kickAim) {
      if (x < 112) return; // el lado del joystick no apunta (sería patear hacia atrás)
      this.aiming = true; this.aimId = id; this.aim = this.aimAt(x, y); return;
    }
    if (this.drag) return; // ya hay un dedo arrastrando
    this.podAuto = null;
    const target = this.pickTeammate(x, y);
    this.drag = { id, x, y, ty0: this.carrier ? this.carrier.y : 35, t: performance.now(), moved: 0, flicked: false, target };
  }

  pointerMove(x: number, y: number, id = 0) {
    if (this.joy && id === this.joy.id) { this.setJoy(x, y); return; }
    if (this.kickAim && this.aiming && id === this.aimId) { this.aim = this.aimAt(x, y); return; }
    const d = this.drag;
    if (!d || d.id !== id) return;
    const dy = y - d.y;
    d.moved = Math.max(d.moved, Math.hypot(x - d.x, dy));
    if (d.moved > 9) d.target = null;
    if (!this.carrier) return;
    const el = performance.now() - d.t;
    if (!d.flicked && el < 200 && Math.abs(dy) > 22) { d.flicked = true; this.dodge(Math.sign(dy)); }
    if (Math.abs(dy) > 3) { this.steerY = clamp(d.ty0 + (dy / PX_Y) * 1.4, -2, 72); this.release(); }
  }

  pointerUp(_x: number, _y: number, id = 0) {
    if (this.joy && id === this.joy.id) { this.joy = null; return; }
    if (this.kickAim && this.aiming && id === this.aimId) {
      this.aimId = null;
      const c = this.carrier;
      if (c && this.aim && this.aim.x > c.x - 2) this.executeKick(this.aim.x, this.aim.y);
      else this.aiming = false;
      return;
    }
    const d = this.drag;
    if (!d || d.id !== id) return;
    this.drag = null;
    this.steerY = null;
    if (d.target && d.moved < 10) this.pass(d.target);
  }

  key(code: string, down: boolean) {
    if (code === 'ArrowUp' || code === 'KeyW') { this.keys.up = down; if (down) this.release(); }
    if (code === 'ArrowDown' || code === 'KeyS') { this.keys.down = down; if (down) this.release(); }
    if (!down) return;
    if (this.sub === 'ruck' && this.ruck?.choose) {
      // teclado: 1-2 tripleta, 3-6 línea; espacio deja las últimas elegidas
      const ch = this.ruck.choose;
      const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].indexOf(code);
      if (k >= 0) { if (k < 2) ch.pod = POD_PLAYS[k]; else ch.line = LINE_PLAYS[k - 2]; sfx.click(); }
      if ((ch.pod && ch.line) || code === 'Space' || code === 'Enter') this.closeChoice();
      return;
    }
    if (this.sub === 'ruck' && this.ruck && (code === 'Space' || code === 'Enter')) { this.ruckTap(); return; }
    if (this.sub !== 'live') return;
    const c = this.carrier;
    if (code === 'Space' && this.atBase) return; // en la base solo se sale con pase o con el joystick
    if (code === 'Space') this.dodge(this.keys.up ? -1 : this.keys.down ? 1 : c && c.y > 35 ? -1 : 1);
    if (code === 'ArrowLeft' || code === 'KeyA') { this.podAuto = null; const t = this.bestOption(-1); if (t) this.pass(t); }
    if (code === 'ArrowRight' || code === 'KeyD') { this.podAuto = null; const t = this.bestOption(1); if (t) this.pass(t); }
    if (code === 'KeyK') {
      if (!c) return;
      if (!this.kickAim) { this.kickAim = true; this.m.timeScale = 0.5; this.aim = { x: c.x + 30, y: c.y }; }
      else if (this.aim) this.executeKick(this.aim.x, this.aim.y);
    }
  }

  /** Toque en el ruck: empuja el pulso a nuestro favor (cuenta mientras el jugador está en el suelo). */
  private ruckTap() {
    const r = this.ruck!;
    r.taps++;
    r.power = Math.min(1, r.power + 0.08);
    r.boost = Math.min(0.7, r.boost + 0.08);
    r.flash = 1;
    sfx.beat();
  }

  /**
   * Pase rápido a un lado (-1 = izquierda del portador, y menor): primero el que toca según la jugada;
   * si el 9 sale de la base, a la punta de la tripleta; si no, el mejor colocado (no el más cercano
   * en anchura: penaliza a quien está muy atrás, como el zaguero, y a quien tiene un rival encima).
   */
  bestOption(side: -1 | 1): Ent | null {
    const c = this.carrier;
    if (!c) return null;
    const m = this.m;
    const ok = (e: Ent | null | undefined): e is Ent => !!e && e !== c && e.canAct && e.state !== 'bound' && !this.isForward(c, e) && e.dist(c.x, c.y) <= 26;
    const des = this.designated();
    if (ok(des) && ((des.y - c.y) * side > 0.5 || Math.abs(des.y - c.y) < 3)) return des;
    if (c.pos === 9) {
      const pod = this.pods.find((p) => ok(p.tip) && (p.tip.y - c.y) * side > 1 && p.tip.dist(c.x, c.y) < 18);
      if (pod) return pod.tip;
    }
    let best: Ent | null = null, bs = 1e9;
    for (const e of m.user) {
      if (!ok(e)) continue;
      const dy = (e.y - c.y) * side;
      if (dy < 1.5) continue;
      const depth = c.x - e.x;
      const press = m.opp.filter((d) => d.canAct && d.dist(e.x, e.y) < 3).length;
      const score = dy + Math.max(0, depth - 3) * 2.2 + press * 5 + (e.pos === 15 && depth > 6 ? 6 : 0);
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }

  // ------------------------------------------------------------------ render
  renderUnder(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const c = this.carrier;
    if (c && m.ball.holder === c && this.sub === 'live') {
      const s = this.screenOf(c);
      const pulse = 4 + Math.round((Math.sin(m.t * 8) + 1) * 1.2);
      ellipse(ctx, s.sx, s.sy, pulse + 1, 2, 'rgba(79,195,247,0.45)');
      ellipse(ctx, s.sx, s.sy, pulse - 1, 1, 'rgba(79,195,247,0.8)');
      // Flecha punteada verde de trayectoria de carrera
      const ahead = m.toScreen(c.x + c.vx * 1.1, c.y + c.vy * 1.1);
      dotted(ctx, s.sx + 3, s.sy, ahead.sx, ahead.sy, '#7CFC6A', 3, m.t * 10);
      ctx.fillStyle = '#7CFC6A';
      ctx.fillRect(Math.round(ahead.sx) - 1, Math.round(ahead.sy) - 1, 3, 3);
      // Líneas guía de pase (opciones de las flechas a cada lado; en dorado, el de la jugada)
      const des = this.designated();
      if (!this.kickAim) for (const side of [-1, 1] as const) {
        const t = this.bestOption(side);
        if (!t) continue;
        const ts = this.screenOf(t);
        const gold = t === des;
        dotted(ctx, s.sx, s.sy - 8, ts.sx, ts.sy - 8, gold ? '#FFD54F' : 'rgba(255,255,255,0.75)', 4);
        ellipse(ctx, ts.sx, ts.sy, 4, 1, gold ? 'rgba(255,213,79,0.8)' : 'rgba(255,255,255,0.5)');
      }
    }
  }

  renderOver(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const c = this.carrier;
    // aviso de pase adelantado: los compañeros a tiro de pase que están por delante del portador llevan un icono rojo
    if (c && m.ball.holder === c && this.sub === 'live' && !this.kickAim) {
      const ahead = m.user
        .filter((e) => e !== c && e.canAct && e.state !== 'bound' && this.isForward(c, e) && e.dist(c.x, c.y) <= 15
          && !(this.atBase && e.dist(this.bx, this.by) < 4))
        .sort((a, b) => a.dist(c.x, c.y) - b.dist(c.x, c.y))
        .slice(0, 4);
      for (const e of ahead) {
        const s = m.toScreen(e.x, e.y);
        const ix = Math.round(s.sx), iy = Math.round(s.sy - e.sprite.h - 10);
        ctx.fillStyle = '#000'; ctx.fillRect(ix - 4, iy - 1, 9, 9);
        ctx.fillStyle = '#E53935'; ctx.fillRect(ix - 3, iy, 7, 7);
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(ix, iy + 1, 1, 3); ctx.fillRect(ix, iy + 5, 1, 1);
      }
    }
    if (this.kickAim && c) {
      const a = this.aim;
      if (a) {
        const k = c.attr.kicking;
        const maxD = 22 + k * 4.4;
        let dx = a.x - c.x, dy = a.y - c.y;
        const d = Math.hypot(dx, dy);
        if (d > maxD) { dx *= maxD / d; dy *= maxD / d; }
        const tx = c.x + dx, ty = c.y + dy;
        const T = 1.0 + Math.hypot(dx, dy) / 26;
        for (let i = 0; i <= 20; i++) {
          const t = (i / 20) * T;
          const x = c.x + (dx * t) / T, y = c.y + (dy * t) / T;
          const z = 0.5 + ((G * T) / 2) * t - 0.5 * G * t * t;
          const s = m.toScreen(x, y, Math.max(0, z));
          if (i > 0 && i % 2 === 0) { ctx.fillStyle = '#FFD54F'; ctx.fillRect(Math.round(s.sx), Math.round(s.sy), 2, 2); }
        }
        const ts = m.toScreen(tx, ty);
        ctx.strokeStyle = '#FFD54F';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(ts.sx) - 4.5, Math.round(ts.sy) - 2.5, 9, 5);
        // a touch: avisa de la regla (desde dentro de tu 22, donde sale; si no, directa = desde donde pateas)
        if (ty < 0 || ty > 70) {
          const msg = c.x <= 22 ? 'A TOUCH: DESDE TU 22, SACAN DONDE SALE' : 'A TOUCH DIRECTA: SACAN DESDE AQUÍ (MEJOR QUE BOTE)';
          textOutline(ctx, msg, VIEW_W / 2 + 30, 202, '#FFD54F', '#000', 'center', false);
        }
      }
    }
  }

  /** Punto de la patada: se puede apuntar fuera de la banda (patada a touch). */
  private aimAt(x: number, y: number) {
    const w = this.m.toWorld(x, y);
    return { x: w.x, y: clamp(w.y, -6, 76) };
  }

  private drawJoystick(ctx: CanvasRenderingContext2D) {
    const j = this.joy;
    ctx.save();
    ctx.globalAlpha = j ? 0.95 : 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.arc(JOY.x, JOY.y, JOY.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(JOY.x + 0.5, JOY.y + 0.5, JOY.r, 0, Math.PI * 2); ctx.stroke();
    const kx = JOY.x + (j ? j.nx * JOY.r : 0), ky = JOY.y + (j ? j.ny * JOY.r : 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(kx, ky, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1E7F43';
    ctx.beginPath(); ctx.arc(kx, ky, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (!j && this.hintT > 0) text(ctx, 'MOVER', JOY.x, JOY.y + JOY.r + 3, '#FFFFFF', 'center');
  }

  /** Panel del primer ruck: tripleta y luego línea. */
  private drawChoice(ctx: CanvasRenderingContext2D) {
    const ch = this.ruck!.choose!;
    const { x, y, w, h } = CH;
    // la vista puede ensancharse durante el partido: los botones siguen al panel
    const cnt = [0, 0];
    for (const cb of this.choiceBtns) cb.b.x = x + 72 + cnt[cb.row]++ * 62;
    ctx.fillStyle = 'rgba(5,5,5,0.88)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFD54F';
    ctx.fillRect(x, y, w, 2);
    ctx.fillRect(x, y + h - 2, w, 2);
    text(ctx, '¡RUCK GANADO! ELIGE LAS DOS JUGADAS', x + w / 2, y + 5, '#FFD54F', 'center');
    text(ctx, '1. TRIPLETA', x + 8, y + 22, '#FFFFFF');
    text(ctx, '2. LÍNEA', x + 8, y + 48, '#FFFFFF');
    for (const cb of this.choiceBtns) {
      const on = (cb.row === 0 ? ch.pod : ch.line) === cb.call;
      cb.b.color = on ? playColor(cb.call) : '#3A3A44';
      drawButton(ctx, cb.b, on);
      if (on) { ctx.fillStyle = '#FFD54F'; ctx.fillRect(cb.b.x, cb.b.y + cb.b.h + 2, cb.b.w, 1); }
    }
    const last = ch.line ?? ch.pod;
    text(ctx, last ? playHelp(last) : `SI NO TOCAS: ${playLabel(this.m.podCall, this.gqj)} > ${playLabel(this.m.lineCall, this.gqj)}`, x + w / 2, y + h - 14, '#BBBBBB', 'center');
    bar(ctx, x + 8, y + h - 5, w - 16, 1, 1 - ch.t / CHOOSE_T, '#FFD54F');
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    // botones pegados al borde derecho (la vista puede ensancharse)
    this.kickBtn.x = VIEW_W - 108; this.passL.x = VIEW_W - 54; this.passR.x = VIEW_W - 54;
    if (this.sub === 'live' && (this.holding || this.joy)) this.drawJoystick(ctx);
    if (this.holding) {
      this.kickBtn.label = this.kickAim ? 'CANCELAR' : 'PATADA';
      this.kickBtn.color = this.kickAim ? '#555' : '#1E7F43';
      drawButton(ctx, this.kickBtn);
      if (!this.kickAim) {
        for (const [btn, side] of [[this.passL, -1], [this.passR, 1]] as const) {
          const ok = !!this.bestOption(side);
          btn.color = ok ? '#3949AB' : '#3A3A44';
          drawButton(ctx, btn);
          // flecha pixel (arriba = izquierda del portador)
          ctx.fillStyle = ok ? '#FFFFFF' : '#888888';
          const ax = btn.x + 7, ay = btn.y + btn.h / 2;
          for (let i = 0; i < 4; i++) ctx.fillRect(ax - i, Math.round(ay + (side < 0 ? -2 + i : 2 - i)), i * 2 + 1, 1);
        }
      }
      if (this.kickAim && this.hints) text(ctx, 'TOCA EL PUNTO DE DESTINO DE LA PATADA', VIEW_W / 2 + 30, 190, '#FFD54F', 'center');
    }
    if (this.sub === 'ruck' && this.ruck?.choose) this.drawChoice(ctx);
    else if (this.sub === 'ruck' && this.ruck) {
      const r = this.ruck;
      const W = 200, x0 = Math.round(VIEW_W / 2 - W / 2), y0 = 222;
      ctx.fillStyle = 'rgba(5,5,5,0.85)';
      ctx.fillRect(x0 - 6, y0 - 14, W + 12, 40);
      textOutline(ctx, r.flash > 0.5 ? '¡EMPUJA!' : '¡TOCA RÁPIDO PARA GANAR EL RUCK!', VIEW_W / 2, y0 - 12, r.flash > 0.5 ? '#7CFC6A' : '#FFD54F', '#000', 'center', false);
      // pulso: verde (nuestro) contra rojo (suyo)
      const split = Math.round(W * r.power);
      ctx.fillStyle = '#1E7F43'; ctx.fillRect(x0, y0, split, 10);
      ctx.fillStyle = '#C62828'; ctx.fillRect(x0 + split, y0, W - split, 10);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x0 + W / 2, y0 - 2, 1, 14);
      ctx.fillStyle = '#FFD54F'; ctx.fillRect(x0 + split - 1, y0 - 3, 3, 16);
      text(ctx, this.m.cfg.userTeam.teamId, x0 - 2, y0 + 1, '#FFFFFF', 'right');
      text(ctx, this.m.cfg.oppTeam.teamId, x0 + W + 3, y0 + 1, '#FFFFFF');
      bar(ctx, x0, y0 + 14, W, 3, 1 - r.t / RUCK_T, '#FFD54F');
    }
    if (this.hints && this.atBase && this.sub === 'live' && this.carrier) {
      const des = this.designated();
      const lab = this.chainLabel();
      const msg = des && lab
        ? `FLECHAS: A ${shortName(des.p).toUpperCase()} · JUGADA ${lab}`
        : 'FLECHAS: A LA TRIPLETA · TOCA AL 10 PARA DÁRSELA EN LA SOMBRA';
      ctx.fillStyle = 'rgba(5,5,5,0.78)';
      ctx.font = FONT;
      const bw = Math.max(300, Math.ceil(ctx.measureText(msg).width) + 14);
      ctx.fillRect(Math.round(VIEW_W / 2 - bw / 2), 52, bw, 16);
      text(ctx, msg, VIEW_W / 2, 54, '#FFD54F', 'center');
    } else if (this.atBase && this.sub === 'live' && this.carrier && (this.maul || this.baseT > 4)) {
      // lo básico: el balón espera a que se pase (o al joystick)
      const blink = Math.floor(this.m.t * 2.5) % 2 === 0;
      if (this.maul || blink) textOutline(ctx, this.maul ? 'MAUL · TOCA A UN COMPAÑERO PARA SACARLA' : 'TOCA A UN COMPAÑERO PARA SACARLA', VIEW_W / 2, 202, '#FFD54F', '#000', 'center', false);
    }
    if (this.hintT > 0 && this.sub === 'live') {
      const a = Math.min(1, this.hintT);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      const hx = Math.round(VIEW_W / 2 - 120);
      ctx.fillRect(hx, 150, 300, 44);
      text(ctx, 'JOYSTICK (IZQ.): MOVER AL PORTADOR', hx + 4, 153, '#FFFFFF');
      text(ctx, 'DESLIZA RÁPIDO: FINTA · TOCA COMPAÑERO: PASE', hx + 4, 163, '#FFFFFF');
      text(ctx, 'FLECHAS: PASE AL MEJOR COLOCADO DE ESE LADO', hx + 4, 173, '#FFFFFF');
      text(ctx, 'ICONO ROJO: ESTÁ POR DELANTE (PASE ADELANTADO)', hx + 4, 183, '#FF8A80');
      ctx.globalAlpha = 1;
    }
  }
}
