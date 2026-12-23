import type { Match, Mode, UserBallOpts } from '../Match';
import { DEF_REALIGN, Ent, PASS_V, POD_DIVE, POD_IN, POD_OUT, SHORT_POD, formation, type FormOpts, type Formation, type Pod, type SetKind } from '../entities';
import { CROSSBAR, FONT, G, HUD_H, POST_HALF, PX_Y, VIEW_W } from '../constants';
import { clamp } from '../rng';
import { crowd, sfx } from '../audio';
import { bar, dotted, drawButton, ellipse, hit, text, textOutline, type Button } from '../render/draw';
import { shortName } from '../../data/positions';
import { isHouse } from '../../data/special';
import { DEFAULT_LINE, LINE_PLAYS, POD_PLAYS, isPodPlay, playColor, playHelp, playLabel, type PlayCall } from '../plays';
import { drawRoutes, playRoutes, type Route } from '../routes';

type Sub = 'setup' | 'live' | 'ruck' | 'dead';

/**
 * Maul tras la touch: avanza sin parar (según la melé de todos los delanteros y lo bien que se empuje en el
 * minijuego) hasta que se saca el balón o se llega a la línea de ensayo, donde la posa el 8.
 */
interface Maul {
  t: number;
  /** Punto de contacto (frente del maul) y desde dónde salió. */
  x: number; y: number; x0: number;
  v: number;
  /** Empuje del minijuego, 0..1: sube al tocar en lo verde; baja al fallar y, poco a poco, con el tiempo. */
  q: number;
  /** Cursor del ritmo, toques dados, espera entre toques y lo último que se ha acertado (0..1). */
  cur: number; taps: number; wait: number; flash: number; acc: number;
  /** Lo que avanza por la melé de los delanteros (m/s) y media anchura de la zona verde (px). */
  base: number; zone: number;
  us: Ent[]; them: Ent[];
  /** El 8, al final del maul: es quien acaba llevando el balón. */
  tail: Ent;
}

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
/**
 * Ataque atascado: si en este rato de juego (s) el balón no gana estos metros, el jackal rival empieza a llegar a los
 * rucks aunque se gane el pulso (sale como un robo más; no se avisa de por qué).
 */
const STALL_T = 20, STALL_M = 10;
/** Tiempo para elegir las jugadas al ganar el primer ruck (luego salen las últimas elegidas). */
const CHOOSE_T = 4.5;
/** Panel de jugadas del primer ruck (arriba y centrado, lejos de los botones y del joystick). */
const CH = { left: 38, bh: 16, gap: 3 };
/** Lo menos que corre quien va a recibir (parte de su velocidad): afloja, pero no se para. */
const RECEIVE_MIN = 0.7;
/** Pase adelantado: si el receptor está más de esto por delante del pasador. */
const FWD_TOL = 0.5;
/** Joystick para mover al portador: en reposo se ve abajo a la izquierda; al tocar, sale donde se pone el dedo. */
const JOY = { x: 60, y: 204, r: 26 };
/** Parte de la pantalla (desde la izquierda) en la que poner el dedo saca el joystick. */
const JOY_ZONE = 0.45;
/** Lo que puede temblar el dedo al tocar a un compañero sin que cuente como arrastrar el joystick. */
const JOY_TAP = 9;
/** x, y: centro (donde se puso el dedo); target: compañero que hay debajo (pase si se suelta sin arrastrar). */
interface Joy { id: number; x: number; y: number; nx: number; ny: number; target: Ent | null }
/** Melé ganada: lo que sigue empujando mientras el balón está a los pies del 8 (m/s y m en total). */
const SCRUM_V = 0.35, SCRUM_PUSH = 1.5;
/** Maul: tiempo con el balón arriba antes de montarlo, ancho de la barra de empuje y lo que suma empujar a tope (m/s). */
const MAUL_WAIT = 1.2, MAUL_W = 190, MAUL_PUSH = 1.35;
/** Sitios del maul (m desde el punto de contacto): los nuestros empujan, los suyos aguantan. El 8, al final con el balón. */
const MAUL_US = [[-0.5, 0], [-0.7, -1.6], [-0.7, 1.6], [-1.5, -0.8], [-1.5, 0.8], [-2.1, -1.9], [-2.1, 1.9]];
const MAUL_THEM = [[0.5, 0], [0.7, -1.6], [0.7, 1.6], [1.5, -0.8], [1.5, 0.8], [2.1, -1.9], [2.1, 1.9]];
const MAUL_TAIL = 2.9;
/**
 * SOMBRA: cuando sale el balón de la base, el 13 corre recto por su calle al menos SOMBRA_STRAIGHT s (si arrancaba
 * parado, hasta ir lanzado) y luego se lanza en curva hacia las manos del 10, girando como mucho SOMBRA_TURN rad/s (la
 * banana), por delante del 12, que viene detrás. Al acabar la jugada sigue su carrera SOMBRA_FOLLOW s antes de volver a
 * la línea.
 */
const SOMBRA_STRAIGHT = 0.3, SOMBRA_TURN = 4.2, SOMBRA_FOLLOW = 0.6;
/** Quien va a placar no frena al llegar al portador (moveTo frena a 3,2 × la distancia): entra a tope. */
const CHASE_ARRIVE = 40;
/** Colores de los botones de pase: izquierda rosa, derecha blanco (la patada va en verde). */
const PASS_L = '#FF4FA3', PASS_R = '#F2F2F2';
/** La patada, separada 14 px a la izquierda de los de pase. */
const KICK_X = 128;
/** Metros a la banda en los que un placaje hacia fuera saca al placado del campo. */
const TOUCH_PUSH = 2.5;

/** Cómo se coloca el ataque según lo pedido: la línea se pone ya para su jugada, aunque antes choque la tripleta. */
const shapeFor = (play?: PlayCall | null, then?: PlayCall | null, pod?: Ent[]): FormOpts => ({
  tenFirst: play === 'fuenlabrada',
  line: (play && !isPodPlay(play) ? play : then) ?? undefined,
  pod,
});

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
  /** Paso de simulación del último fotograma (para prever dónde recibe quien va a coger un pase). */
  private stepDt = 1 / 60;
  carrier: Ent | null = null;
  lastPasser: Ent | null = null;
  jogT = 0;
  slowT = 0;
  evadeT = 0; dodgeT = 0; dodgeDir = 0; dodgeCd = 0;
  steerY: number | null = null;
  drag: { id: number; x: number; y: number; ty0: number; t: number; moved: number; flicked: boolean; target: Ent | null } | null = null;
  joy: Joy | null = null;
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
  kickBtn: Button = { id: 'kick', x: VIEW_W - KICK_X, y: 212, w: 50, h: 42, label: 'PATADA' };
  // izquierda del portador = hacia arriba en pantalla (ataca hacia la derecha)
  // Lado derecho: pases y patada. El lado izquierdo es para el joystick.
  // pase: grandes, cada uno de un color (izquierda rosa, derecha blanco; la patada, verde) y separados entre sí y de la
  // patada, para no pulsar uno por otro
  passL: Button = { id: 'passL', x: VIEW_W - 64, y: 186, w: 60, h: 28, label: '  IZQ', color: PASS_L };
  passR: Button = { id: 'passR', x: VIEW_W - 64, y: 226, w: 60, h: 28, label: '  DCHA', color: PASS_R, ink: '#1A1A1A' };
  /** Cuadro de controles al empezar (solo con «Mostrar controles» en Ajustes). */
  hintT: number;
  lastBallX = 0;
  passChecked = new Set<Ent>();
  /** El 9 espera en la base del ruck hasta que el usuario actúa (o pase automático al apertura). */
  atBase = false;
  baseT = 0;
  /** Delantero que limpia el ruck: se queda encima y el balón queda en el suelo detrás de él, para el 9. */
  cleaner: Ent | null = null;
  /** Los dieciséis de la melé, agarrados hasta que sale el balón, y lo que ha empujado la nuestra. */
  private pack: Ent[] = [];
  private pushed = 0;
  /** El 9 que viene corriendo a la base (recogió otro). */
  nineComing: Ent | null = null;
  /** Touch ganada: el saltador espera el pase; si no se pasa, se monta el maul. */
  jumper: Ent | null = null;
  maul: Maul | null = null;
  /** Pase pedido desde el saltador o el maul: primero va al 9 y el 9 se la da a este. */
  afterBase: Ent | null = null;
  /** Jugada en marcha: la de la línea pedida en la melé o touch, o la de la tripleta pedida en el primer ruck. */
  play: {
    call: PlayCall; active: boolean; /** Cruz: el 12 ya se la ha devuelto al 10. */ looped?: boolean;
  } | null = null;
  /**
   * SOMBRA (pedida ya o detrás de la tripleta): segundos desde que el balón salió de la base (arranca la carrera del 13),
   * si ya se ha lanzado hacia el 10 y en qué segundo se acabó la jugada (la recibió el 12).
   */
  decoy: { t: number; cut: boolean; end?: number } | null = null;
  /** El delantero que ha recibido de la punta en el ROJO: está para chocar, y para soltarla hay que insistir. */
  private crasher: Ent | null = null;
  private crashTap = -1e9;
  /** Cruz: pase pedido al 10 que aún no ha pasado por detrás del 12; sale en cuanto pase (t: lo que se espera). */
  private loopWait: { to: Ent; t: number } | null = null;
  /**
   * Jugada de la línea que va detrás de la de la tripleta: arranca cuando el balón va al 10 o, si la tripleta choca,
   * en el ruck siguiente.
   */
  thenPlay: PlayCall | null = null;
  /**
   * Defensores que muerden el engaño de la jugada (by): se van con quien no es (to) o se quedan clavados (null) hasta
   * que se dan cuenta, un momento después de que la reciba el bueno (t; hasta entonces, infinito).
   */
  /** Defensores que han picado: a por quién van (o clavados), hasta cuándo y por qué jugada. fast: se van con él a tope (sombra). */
  private lures = new Map<Ent, { to: Ent | null; t: number; by: object; fast?: boolean }>();
  private lured: object | null = null;
  /** En esta fase ya se ha roto la línea rival. */
  private broke = false;
  /** Rucks ganados ya en esta posesión: en el primero se eligen las dos jugadas. */
  rucks = 0;
  /** Hasta dónde ha llegado el balón en esta posesión y cuánto rato de juego lleva sin ganar STALL_M metros más. */
  private prog: { x: number; t: number };
  choiceBtns: { b: Button; call: PlayCall; row: 0 | 1 }[] = [];
  /** Panel de jugadas: arriba, en una esquina (la del lado que no tapa el balón), con su botón de cerrar. */
  private panel = { x: 0, y: 0, w: 0, h: 0, side: -1 as 1 | -1 };
  private closeBtn: Button = { id: 'close', x: 0, y: 0, w: 16, h: 11, label: '' };
  /** Arriba a la derecha (como la pausa a la izquierda): pedir jugadas para el próximo ruck en cualquier momento. */
  playsBtn: Button = { id: 'plays', x: VIEW_W - 58, y: HUD_H + 5, w: 54, h: 24, label: 'JUGADAS' };
  /** Panel abierto a mano para pedir las jugadas del próximo ruck (el juego sigue mientras tanto). */
  asking = false;
  /** Punta de la tripleta que acaba de recibir del 9: decide en un momento (rojo, negro o chocar). */
  podAuto: { tip: Ent; pod: Pod; t: number } | null = null;
  /** FUENLABRADA: el 10 que acaba de recibir fija un momento a su defensa y se la da a la punta de la tripleta. */
  tenAuto: { ten: Ent; t: number } | null = null;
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
    this.form = formation(m.user, m.opp, this.bx, this.by, 1, kind, keep, shapeFor(opts.play, opts.then, opts.pod));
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
    if (opts.play) this.play = { call: opts.play, active: true };
    this.thenPlay = opts.then ?? null;
    this.rucks = opts.rucks ?? 0;
    this.prog = opts.prog ? { ...opts.prog } : { x: this.bx, t: 0 };
    this.hintT = m.firstPossession && m.cfg.settings.showHints ? 7 : 0;
    m.firstPossession = false;
    m.stats.phases++;
    if ((kind === 'restart' || kind === 'tap') && !continuous) m.snapCamera();
    if (continuous) this.goLive();
  }

  /** El reloj se para mientras se eligen las jugadas del primer ruck. */
  get clockRunning() { return this.sub !== 'dead' && !this.ruck?.choose; }
  get L() { return this.m.oppLevel; }
  /** Ritmo de los defensores según el nivel del rival (parte de la velocidad de cada uno). */
  private get rivalPace() { return 0.84 + Math.min(this.L, 12) * 0.026; }
  private get gqj() { return isHouse(this.m.cfg.userTeam.teamId); }
  /** Tripleta a la que pertenece un jugador en esta fase. */
  private podOf(e: Ent): Pod | undefined { return this.pods.find((p) => p.tip === e || p.inside === e || p.outside === e); }
  /** Quita las decisiones automáticas en marcha (la punta de la tripleta, el 10 de la fuenlabrada): manda el usuario. */
  private cancelAuto() { this.podAuto = null; this.tenAuto = null; }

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

  /** Jugadas en marcha: "NEGRO > REDOBLE" (tripleta y luego línea) o solo una. */
  private chainLabel(): string | null {
    const calls: PlayCall[] = [];
    if (this.play?.active) calls.push(this.play.call);
    if (this.thenPlay) calls.push(this.thenPlay);
    return calls.length ? calls.map((c) => playLabel(c, this.gqj)).join(' > ') : null;
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    const m = this.m;
    this.stepDt = dt;
    if (this.hintT > 0) this.hintT -= dt;
    // rato de juego sin ganar metros (se cuenta en juego y en el ruck, no mientras se eligen jugadas)
    if (this.sub === 'live' || (this.sub === 'ruck' && !this.ruck?.choose)) {
      this.prog.t += dt;
      if (m.ball.x >= this.prog.x + STALL_M) { this.prog.x = m.ball.x; this.prog.t = 0; }
    }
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
    if (this.sub === 'live' && this.atBase && this.pack.length && m.ball.state === 'held') {
      const e = this.eight(), b = m.ball;
      if (e) { b.x = e.x - 0.5; b.y = e.y; b.z = 0.08; }
    }
  }

  // ------------------------------------------------------------------ maul (touch sin pase)
  /** Se monta el maul alrededor del saltador: entran todos los delanteros (menos la tripleta de la touch reducida). */
  private startMaul() {
    const m = this.m;
    const c = this.jumper!;
    const pack = m.user.filter((e) => e.pos <= 8 && e.canAct && !this.opts.pod?.includes(e));
    // el balón acaba en el 8, al final del maul (si no está, en el delantero de número más alto)
    const tail = [...pack].sort((a, b) => b.pos - a.pos)[0] ?? c;
    const near = (a: Ent, b: Ent) => (a === c ? -1 : b === c ? 1 : a.dist(c.x, c.y) - b.dist(c.x, c.y));
    const us = pack.filter((e) => e !== tail).sort(near).slice(0, MAUL_US.length);
    const them = m.opp.filter((e) => e.pos <= 8 && e.canAct && !(this.opts.pod && SHORT_POD.includes(e.pos)))
      .sort((a, b) => a.dist(c.x, c.y) - b.dist(c.x, c.y)).slice(0, MAUL_THEM.length);
    // cuánto avanza solo con la melé de todos los delanteros, contra el nivel del rival
    const fw = m.user.filter((e) => e.pos <= 8 && e.state !== 'out');
    const diff = fw.reduce((s, e) => s + e.attr.scrum, 0) / Math.max(1, fw.length) - this.L;
    const x = c.x + 0.5, y = clamp(c.y, 3, 67);
    this.maul = {
      t: 0, x, y, x0: x, v: 0, q: 0.35, cur: m.rng.range(0, Math.PI * 2), taps: 0, wait: 0.3, flash: 0, acc: 0,
      base: clamp(0.45 + diff * 0.09, 0.05, 1), zone: clamp(24 + diff * 3, 10, 40), us, them, tail,
    };
    if (this.kickAim) { this.kickAim = false; this.aim = null; m.timeScale = 1; }
    m.float('¡MAUL!', c.x, c.y, '#FFD54F');
    sfx.beat();
  }

  /** ¿Está agarrado al maul (o corriendo a agarrarse)? */
  private inMaul(e: Ent) { const mm = this.maul; return !!mm && (e === mm.tail || mm.us.includes(e) || mm.them.includes(e)); }

  /** Línea de la defensa con el maul en marcha: por detrás del último pie de los suyos. */
  private maulLine(mm: Maul, d: Ent) { return Math.min(109, mm.x + (d.pos === 15 ? 17 : d.pos === 11 || d.pos === 14 ? 5.5 : 3)); }

  private endMaul() {
    const mm = this.maul;
    if (!mm) return;
    // el balón sale de donde ha llegado el maul: ahí están ahora la base y la línea de fuera de juego
    this.bx = mm.x - MAUL_TAIL; this.by = mm.y;
    for (const d of this.m.opp) { const t = this.form.targets.get(d); if (t) this.form.targets.set(d, { x: this.maulLine(mm, d), y: t.y }); }
    for (const e of [mm.tail, ...mm.us, ...mm.them]) if (e.state === 'bound') e.timer = 0.35;
    this.maul = null;
  }

  /** Dónde va el cursor del ritmo (0..1; el centro, 0,5, es lo mejor). */
  private maulCursor(mm: Maul) { return (Math.sin(mm.cur) + 1) / 2; }

  /** Toque en el maul: en lo verde empuja (más cuanto más al centro); fuera, se pierde empuje. */
  private maulTap() {
    const mm = this.maul!;
    if (mm.wait > 0) return;
    mm.acc = clamp(1 - (Math.abs(this.maulCursor(mm) - 0.5) * MAUL_W) / (mm.zone * 1.6), 0, 1);
    mm.wait = 0.2; mm.flash = 0.55; mm.taps++;
    if (mm.acc >= 0.375) { mm.q = Math.min(1, mm.q + 0.12 + mm.acc * 0.24); sfx.good(); }
    else { mm.q = Math.max(0, mm.q - 0.2); sfx.bad(); }
  }

  /** El maul avanza sin parar hasta que se saca el balón: melé de los delanteros más lo bien que se empuje. */
  private updateMaul(dt: number) {
    const m = this.m;
    const mm = this.maul!;
    const c = this.carrier;
    if (!c || c !== this.jumper || m.ball.holder !== c) { this.endMaul(); return; }
    mm.t += dt; mm.wait -= dt; mm.flash = Math.max(0, mm.flash - dt);
    mm.cur += dt * Math.min(6, 3.1 + mm.taps * 0.1);
    mm.q = Math.max(0, mm.q - 0.09 * dt);
    // hasta que no se han agarrado unos cuantos casi no anda
    const set = mm.us.filter((e) => e.state === 'bound').length >= Math.min(3, mm.us.length);
    mm.v += ((mm.base + mm.q * MAUL_PUSH) * (set ? 1 : 0.2) - mm.v) * Math.min(1, dt * 3);
    mm.x += mm.v * dt;
    // cada uno a su sitio: llega corriendo y se agarra; ya agarrado, va con el maul
    const place = (e: Ent, dx: number, dy: number, face: 1 | -1) => {
      if (!e.canAct) return;
      const x = mm.x + dx, y = clamp(mm.y + dy, 1, 69);
      if (e.state !== 'bound' && e.dist(x, y) > 1.1) { e.state = 'run'; e.moveTo(x, y, e.maxSpeed * 1.5, dt, 40, 6); return; }
      const k = Math.min(1, dt * 9);
      e.x += (x - e.x) * k; e.y += (y - e.y) * k;
      e.vx = face > 0 ? mm.v : 0; e.vy = 0; e.facing = face; e.state = 'bound'; e.timer = 0.4;
    };
    mm.us.forEach((e, i) => place(e, MAUL_US[i][0], MAUL_US[i][1], 1));
    mm.them.forEach((e, i) => place(e, MAUL_THEM[i][0], MAUL_THEM[i][1], -1));
    place(mm.tail, -MAUL_TAIL, 0, 1);
    // el saltador se la pasa al 8 de mano a mano en cuanto se agarra detrás
    if (c !== mm.tail && mm.tail.state === 'bound') {
      this.carrier = this.jumper = mm.tail;
      m.ball.holder = mm.tail; m.ball.state = 'held';
      this.carryStart = mm.tail.x;
    }
    // la base va con el maul: detrás de él esperan el 9 y la línea
    this.bx = mm.x - MAUL_TAIL; this.by = mm.y;
    const nine = m.user.find((e) => e.pos === 9 && e.canAct);
    if (nine && nine !== mm.tail) nine.hustle(mm.x - MAUL_TAIL - 1.5, clamp(mm.y + this.form.side * 0.6, 1, 69), dt);
    // en la línea de ensayo: el 8 se tira y la posa
    const by8 = this.carrier!;
    if (by8.x >= 99.2 || mm.x >= 101.8) { this.endMaul(); by8.x = Math.max(by8.x, 100.4); this.scoreTry(by8); }
  }

  private updateSetup(dt: number) {
    const m = this.m;
    this.setupT += dt;
    for (const e of m.all) {
      if (!e.canAct) continue;
      const t = this.form.targets.get(e);
      if (t) e.hustle(t.x, t.y, dt);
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
    // Forma de ataque: tras melé, touch o recogida, los delanteros salen hacia las tripletas. En melé y touch la línea
    // ya está en su sitio, y la touch reducida trae hecha su tripleta con los que sobran
    const shape = this.kind === 'ruck' || this.kind === 'tap' ? this.form : formation(m.user, m.opp, this.bx, this.by, 1, 'tap', this.form.side);
    const setPiece = this.kind === 'scrum' || this.kind === 'lineout', short = !!this.opts.pod;
    // melé y touch completa: los ocho delanteros están en la fase estática, no hay tripletas
    this.pods = short ? this.form.pods : setPiece ? [] : shape.pods;
    let left = 0;
    for (const e of m.user) {
      const own = setPiece && (e.pos >= 10 || (short && !!this.podOf(e)));
      const t = (own ? this.form : shape).targets.get(e);
      if (!t) continue;
      e.offX = t.x - this.bx;
      e.offY = t.y - this.by;
      // la fila de la touch reducida, cuando salga el balón, va al apoyo por dentro de la tripleta
      if (short && e.pos <= 8 && !own) { e.offX = -3 - left * 0.4; e.offY = (1 + left * 1.3) * this.form.side; left++; }
      if (this.form.bound.includes(e) && e !== c && e.dist(this.bx, this.by) < 3.5) { e.state = 'bound'; e.timer = 0.9; e.offX = -3; }
    }
    // melé: los dieciséis siguen agarrados, empujando, hasta que sale el balón
    if (this.kind === 'scrum' && this.atBase) {
      this.pack = m.all.filter((e) => e.pos <= 8 && e.canAct);
      for (const e of this.pack) { e.state = 'bound'; e.timer = 999; e.vx = e.vy = 0; }
    }
    for (const d of m.opp) d.mark = this.form.marks.get(d) || null;
    const d9 = m.opp.find((d) => d.pos === 9);
    if (d9) d9.mark = nine;
    // ruck: un delantero se queda limpiando encima del balón; el 9, detrás, espera para levantarlo
    if (this.atBase && this.kind === 'ruck' && c === nine) {
      const fw = m.user.filter((e) => e.pos <= 8 && e.canAct && e.state !== 'down' && !this.podOf(e))
        .sort((a, b) => a.dist(this.bx, this.by) - b.dist(this.bx, this.by));
      const cl = fw[0] ?? m.user.filter((e) => e.pos <= 8 && e.canAct && e.state !== 'down').sort((a, b) => a.dist(this.bx, this.by) - b.dist(this.bx, this.by))[0];
      if (cl) {
        this.cleaner = cl;
        cl.x = this.bx + 0.5; cl.y = this.by; cl.vx = cl.vy = 0; cl.facing = 1;
        cl.state = 'bound'; cl.timer = 999;
      }
      nine.x = this.bx - 1.5; nine.y = this.by; nine.vx = nine.vy = 0; nine.facing = 1;
    }
    sfx.beat(); // la jugada se lee arriba, en el marcador: aquí taparía a la tripleta y las flechas
  }

  /** El balón sale de la base: la defensa empieza a subir. */
  private release() {
    if (!this.atBase) return;
    this.atBase = false;
    // sombra: el 13 arranca su carrera en cuanto sale el balón
    if ((this.play?.active && this.play.call === 'sombra') || this.thenPlay === 'sombra') this.decoy = { t: 0, cut: false };
    if (this.cleaner) { this.cleaner.timer = 0.5; this.cleaner = null; }
    // la melé se deshace: primero los nuestros, que saben por dónde sale
    for (const e of this.pack) if (e.state === 'bound') e.timer = e.team === 0 ? 0.35 : 0.6;
    this.pack = [];
    this.nineComing = null;
    if (this.maul) this.endMaul();
    this.jumper = null;
    this.jogT = 0.35;
  }

  /** Joystick con el balón en la base: en la melé y el maul la coge el 8 y sale con ella; en el ruck, el 9. */
  private pickAndGo() {
    if (!this.atBase) return;
    const scrum = this.kind === 'scrum' && this.pack.length > 0;
    const eight = scrum ? this.eight() : this.maul?.tail.state === 'bound' ? this.maul.tail : null;
    this.release();
    if (!eight || eight === this.carrier || !eight.canAct) return;
    this.autoPass = null; this.afterBase = null;
    eight.state = 'run'; eight.timer = 0;
    this.lastPasser = null;
    this.setCarrier(eight);
  }

  /** El 8 de la melé (si no está, el delantero de número más alto). */
  private eight(): Ent | null { return this.pack.filter((e) => e.team === 0).sort((a, b) => b.pos - a.pos)[0] ?? null; }

  /** Melé ganada con el balón a los pies del 8: los ocho siguen empujando, y con ellos van la base y el fuera de juego. */
  private updateScrum(dt: number) {
    const left = SCRUM_PUSH - this.pushed;
    if (left <= 0 || this.bx > 94) return;
    const dx = Math.min(left, SCRUM_V * dt);
    this.pushed += dx; this.bx += dx;
    for (const e of this.pack) { e.x += dx; e.vx = e.vy = 0; }
    for (const t of this.form.targets.values()) t.x += dx;
    if (this.carrier) this.carrier.x += dx;
  }

  private setCarrier(e: Ent) {
    const b = this.m.ball;
    const prev = this.lastPasser;
    this.carrier = e;
    b.holder = e; b.state = 'held';
    this.carryStart = e.x;
    if (e.team === 0) this.m.log.carries++;
    this.passChecked.clear();
    // tripleta: la punta que recibe del 9 la suelta según le llega (rojo: al de fuera; negro: por detrás al 10); si
    // espera, ya tiene encima a la defensa. Sin jugada pedida se lo piensa un poco más
    const pod = this.pods.find((p) => p.tip === e), pods0 = this.pods[0];
    if (pod && prev && prev.pos === 9) this.podAuto = { tip: e, pod, t: this.play?.active && isPodPlay(this.play.call) ? 0.12 : 0.35 };
    if (e !== this.crasher) this.crasher = null;
    this.loopWait = null;
    // fin de la jugada cuando recibe quien la termina
    const p = this.play;
    if (p?.active && p.call === 'cruz') {
      // cruz: el 12 se lanza hacia dentro, hacia el 10, y el 10 se redobla por su espalda para que se la devuelva
      if (e.pos === 12 && !p.looped) this.steerY = clamp(e.y - this.form.side * 2.5, 1, 69);
      if (e.pos === 10 && prev?.pos === 12) p.looped = true;
    }
    if (p?.active && p.call === 'fuenlabrada' && e.pos === 10 && prev?.pos === 9) this.tenAuto = { ten: e, t: 0.15 };
    // la punta la ha soltado: los que iban a por ella tardan un momento en darse cuenta
    if (pods0 && prev === pods0.tip) this.wakeLures();
    if (p?.active && this.playDone(p, e)) {
      p.active = false;
      if (p.call === 'sombra' && this.decoy) this.decoy.end = this.decoy.t;
      this.wakeLures();
      this.m.float(`¡${playLabel(p.call, this.gqj)}!`, e.x, e.y, '#FFD54F');
    }
  }

  /** ¿Recibe quien termina la jugada? (cruz: el 13; sombra: el 12; zaguero: el 15; heineken: el ala; fuenlabrada: la punta). */
  private playDone({ call }: { call: PlayCall }, e: Ent): boolean {
    if (call === 'cruz') return e.pos === 13;
    if (call === 'sombra') return e.pos === 12;
    if (call === 'zaguero') return e.pos === 15;
    if (call === 'heineken') return e.pos === 11 || e.pos === 14;
    if (call === 'fuenlabrada') return e === this.pods[0]?.tip;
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
    // apuntando una patada se suelta el balón (pase, placaje, touch): se acaba la cámara lenta
    if (this.kickAim) { this.kickAim = false; this.aiming = false; this.aimId = null; this.aim = null; this.m.timeScale = 1; }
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

    // --- decisiones automáticas: saltador -> 9, punta de la tripleta y 10 de la fuenlabrada
    if (this.autoPass && this.carrier && b.holder === this.carrier) {
      this.autoPass.t -= dt;
      if (this.autoPass.t <= 0) { const ap = this.autoPass; this.autoPass = null; if (ap.to.canAct) this.pass(ap.to, ap.toBase); }
    }
    if (this.podAuto) {
      const pa = this.podAuto;
      if (b.holder !== pa.tip || this.carrier !== pa.tip || !pa.tip.canAct) this.podAuto = null;
      else if ((pa.t -= dt) <= 0) { this.podAuto = null; this.podCall(pa.tip, pa.pod); }
    }
    // la tripleta se ha deshecho (la punta en el suelo o atada) antes de recibir: fuera rojo y negro
    const tip0 = this.pods[0]?.tip;
    if (this.play?.active && (this.play.call === 'rojo' || this.play.call === 'negro') && b.holder !== tip0
      && !(b.state === 'pass' && b.pass?.to === tip0) && (!tip0 || !tip0.canAct || tip0.state === 'bound')) this.dropPodPlay();
    if (this.tenAuto) {
      const ta = this.tenAuto, tip = this.pods[0]?.tip;
      if (b.holder !== ta.ten || this.carrier !== ta.ten || !tip?.canAct) this.tenAuto = null;
      else if ((ta.t -= dt) <= 0) {
        // espera (como mucho un segundo) a que la punta venga por detrás de él
        if (!this.isForward(ta.ten, tip)) { this.tenAuto = null; this.pass(tip); }
        else if (ta.t < -1) this.tenAuto = null;
      }
    }

    const c = this.carrier;
    const holding = !!c && b.holder === c && c.canAct;
    if (this.decoy) this.decoy.t += dt;
    if (this.loopWait) {
      const lw = this.loopWait;
      if (!holding || !lw.to.canAct) this.loopWait = null;
      else if (!this.isForward(c!, lw.to)) { this.loopWait = null; this.pass(lw.to); }
      else if ((lw.t -= dt) <= 0) { this.loopWait = null; sfx.bad(); }
    }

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
        nine.hustle(this.bx - 1.5, this.by, dt);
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
      if (this.jumper && c === this.jumper && !this.maul && this.baseT > MAUL_WAIT) this.startMaul();
    } else if (holding) {
      const cc = c!;
      // carrera larga: se va frenando según su Resistencia
      cc.runM += Math.hypot(cc.vx, cc.vy) * dt;
      const tired = cc.runMul;
      // cruz: el 12 se lanza de cabeza hacia delante para que el 10 le pase por la espalda
      const surge = this.play?.active && this.play.call === 'cruz' && !this.play.looped && cc.pos === 12 ? 1.15 : 1;
      const speed = cc.maxSpeed * tired * surge * (this.jogT > 0 ? 0.62 : 1) * (this.slowT > 0 ? 0.6 : 1);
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
      // ha roto la línea: por delante ya no queda nadie, como mucho el zaguero
      if (!this.broke && cc.x > this.bx + 1 && !m.opp.some((o) => o.canAct && o.pos !== 15 && o.x > cc.x + 0.3 && Math.abs(o.y - cc.y) < 10)) {
        this.broke = true;
        m.highlight('linea');
      }
      if (cc.x >= 100) { this.scoreTry(cc); return; }
      if (cc.y < 0 || cc.y > 70) { this.touchOut(cc.x, cc.y < 35 ? 'top' : 'bottom', false); return; }
    }

    // --- apoyos: acompañan al portador sin recular
    const receiver = b.state === 'pass' && b.pass ? b.pass.to : null;
    const ref = holding ? c! : receiver;
    for (const e of m.user) {
      if ((e === c && holding) || !e.canAct || e.state === 'bound' || e === this.nineComing || this.inMaul(e) || (this.maul && e.pos === 9)) continue;
      if (b.state === 'air' || b.state === 'loose') { this.chaseKick(e, dt); continue; }
      if (e === receiver) {
        // el receptor entra lanzado. Si va muy plano afloja un poco, para recibir a la altura de donde se soltó el balón
        // (que el pase no parezca adelantado), pero nunca se para: guarda la mayor parte de la carrera
        const pf = b.pass!;
        const left = Math.max(0.05, pf.dur - pf.t);
        const maxVx = Math.max((pf.sx - e.x) / left, e.maxSpeed * (pf.dur > 0.6 ? RECEIVE_MIN - 0.1 : RECEIVE_MIN));
        e.steer(Math.min(e.maxSpeed, maxVx), e.vy * 0.85, dt, 18);
        continue;
      }
      if (!ref) { e.moveTo(e.x + 1, e.y, e.maxSpeed * 0.5, dt); continue; }
      this.support(e, ref, dt);
    }

    // --- defensa
    this.updateDefense(dt);

    if (this.maul) this.updateMaul(dt);
    if (this.atBase && this.pack.length) this.updateScrum(dt);

    // --- balón en pase / patada
    if (b.state === 'pass') this.updatePass(dt);
    else if (b.state === 'air' || b.state === 'loose') this.updateLooseBall(dt);

    // --- placajes
    // con el balón aún en la base del ruck no se puede placar al 9 (fuera de juego)
    if (this.carrier && b.holder === this.carrier && this.sub === 'live' && !this.atBase && !this.autoPass) {
      const cc = this.carrier;
      for (const d of m.opp) {
        if (!d.canAct || d.state === 'bound') continue; // agarrado aún a la melé o al maul
        if (d.dist(cc.x, cc.y) < 0.9) { this.resolveTackle(d, cc); break; }
      }
    }
  }

  /** Movimiento de un apoyo: acompaña a quien la lleva guardando su hondura, sin recular, para poder recibir lanzado. */
  private support(e: Ent, ref: Ent, dt: number) {
    // touch: la fila espera junto al saltador (para el maul) hasta que sale el balón; solo se mueve la tripleta de los
    // que sobran en la reducida. En la melé los ocho siguen agarrados (updateScrum)
    if (this.atBase && this.kind === 'lineout' && e.pos <= 8 && !this.podOf(e)) { e.steer(0, 0, dt, 10); return; }
    // balón en la base: cada uno, a la carrera, a su sitio de la fase, también hacia atrás (nadie en fuera de juego)
    if (this.atBase) { e.hustle(this.bx + e.offX, clamp(this.by + e.offY, 1, 69), dt); return; }
    if (this.sombraDecoy(e, ref, dt)) return;
    const run = this.playSpot(e, ref);
    const sp = run ? { x: run.x, y: clamp(run.y, 1, 69) } : this.supportSpot(e, ref);
    // por delante del balón con el portador casi parado: se vuelve a poner detrás (si no, el pase iría adelantado),
    // salvo que su carrera de la jugada vaya por delante a propósito
    if (e.x > ref.x - 0.2 && ref.vx < 2.5 && !(run && run.x > ref.x)) {
      e.moveTo(sp.x, sp.y, e.maxSpeed * 0.75, dt);
      return;
    }
    // cruz: el 10 se redobla por la espalda del 12 (también hacia atrás si se ha quedado por delante: si no, el pase de
    // vuelta sale adelantado)
    if (run && e.pos === 10 && this.play?.active && this.play.call === 'cruz' && !this.play.looped && ref.pos === 12) {
      e.moveTo(sp.x, sp.y, e.maxSpeed * 1.2, dt, 26, 4); return;
    }
    if (run && e.x <= sp.x) { e.moveTo(sp.x, sp.y, e.maxSpeed * 1.2, dt, 24, 4); return; }
    // hondura que le toca y sitio que le queda por detrás del balón: mientras quede, no se para aunque el de delante frene
    const need = Math.max(1.4, ref.x - sp.x), room = ref.x - e.x;
    const floor = e.maxSpeed * 0.6 * clamp((room - 0.8) / (need - 0.8), 0, 1);
    const pf = this.m.ball.state === 'pass' ? this.m.ball.pass : null;
    let want: number;
    if (pf && pf.to === ref && !run) {
      // el balón va a otro: a llegar a su hondura justo cuando ese lo coja (a la altura de donde se soltó, si llega)
      const left = Math.max(0.1, pf.dur - pf.t);
      want = (Math.min(pf.sx, ref.x + ref.maxSpeed * left) - need - e.x) / left;
    } else want = ref.vx + (sp.x - e.x) * 2; // al ritmo de quien la lleva, corrigiendo lo que se ha ido
    // sin ir del todo a tope (salvo que se quede atrás): el último acelerón, para cuando le vaya el balón
    const late = sp.x - e.x;
    const top = late > 3 ? Math.max(e.maxSpeed * 1.08, ref.maxSpeed * 1.06) : e.maxSpeed * (late > 1.2 ? 1 : 0.94);
    const vx = clamp(want, floor, top);
    // quien corre la jugada (se cruza, hace de señuelo, entra en la línea) se abre o se cierra a tope
    const lat = e.maxSpeed * (run ? 1.1 : 0.6);
    const vy = clamp((sp.y - e.y) * (run ? 3 : 1.6), -lat, lat);
    e.steer(vx, vy, dt, run ? 22 : 14);
  }

  /** Lo atrás que tiene que venir para coger a tope un pase de `lat` metros a la altura de quien lo da: lo que corre mientras vuela. */
  private passDepth(e: Ent, lat: number) {
    const k = e.maxSpeed / PASS_V;
    return 0.2 + (lat * k) / Math.sqrt(1 - k * k);
  }

  /** Sitio de cada compañero respecto al portador: línea escalonada y tripletas. */
  private supportSpot(e: Ent, ref: Ent): { x: number; y: number } {
    // la tripleta apoya a su punta: el interior pegado a su hombro y el de fuera un poco más lejos
    const pod = this.podOf(e);
    if (pod && ref === pod.tip) {
      const g = e === pod.inside ? POD_IN : POD_OUT;
      return { x: ref.x - g.back, y: clamp(ref.y + (e === pod.inside ? -pod.out : pod.out) * g.lat, 1, 69) };
    }
    // si la ha dado a uno de los suyos, los otros dos van a los hombros de ese
    if (pod && (ref === pod.inside || ref === pod.outside)) {
      return { x: ref.x - 1.1, y: clamp(ref.y + (Math.sign(e.y - ref.y) || -pod.out) * 1.6, 1, 69) };
    }
    // con una jugada de la línea en marcha, los de fuera del portador guardan su calle (la separación de la jugada);
    // si no, la línea entera va acompañando al balón hacia fuera
    const lined = !!this.play?.active && !isPodPlay(this.play.call) && (e.offY - ref.offY) * this.form.side > 0;
    const slotY = clamp(this.by + e.offY + (ref.y - this.by - (lined ? ref.offY : 0)) * 0.4, 1, 69);
    // mientras la lleva un delantero o el 9, la línea se monta a partir del 10, que va detrás de las tripletas: cada uno
    // guarda respecto a él el sitio de la formación
    if (e.pos >= 11 && ref.pos <= 9) {
      const ten = this.m.user.find((q) => q.pos === 10 && q.canAct && q.state !== 'bound');
      if (ten && ten.x < ref.x && ten.dist(ref.x, ref.y) < 20) {
        return { x: ten.x + e.offX - ten.offX, y: clamp(ten.y + e.offY - ten.offY, 1, 69) };
      }
    }
    const lat = Math.abs(slotY - ref.y);
    let depth: number;
    if (e.pos === 15) depth = 7.5;
    else if (e.pos <= 9) depth = 2.4 + Math.min(2.2, lat * 0.08);
    // tres cuartos por fuera del balón: más atrás cuanto más abiertos, lo que corren mientras les vuela el pase
    else if ((slotY - ref.y) * this.form.side > 0) depth = clamp(this.passDepth(e, lat), 1.8, 12);
    // por dentro, en apoyo de quien la lleva
    else depth = clamp(1 + lat * 0.22, 1.4, 7);
    return { x: ref.x - depth, y: slotY };
  }

  /**
   * SOMBRA: el 13 es el señuelo. Espera en su calle, plano, por fuera del 12; cuando sale el balón corre recto un poco y
   * luego se lanza en curva (banana) a las manos del 10, como si fuera a quitarle el balón: se cruza por delante del 12,
   * que viene detrás, hondo, y la recibe por su espalda. Al acabar la jugada sigue un poco su carrera. Devuelve si le ha
   * movido.
   */
  private sombraDecoy(e: Ent, ref: Ent, dt: number): boolean {
    const dc = this.decoy;
    if (e.pos !== 13 || !dc) return false;
    const sp = e.maxSpeed * 1.2;
    if (dc.end !== undefined) {
      // jugada acabada: sigue su carrera hacia delante, frenando, antes de volver a la línea
      if (dc.t - dc.end >= SOMBRA_FOLLOW) return false;
      e.steer(Math.max(e.vx, e.maxSpeed * 0.8), e.vy * 0.4, dt, 14);
      return true;
    }
    const p = this.play;
    if (!(p?.active && p.call === 'sombra') && this.thenPlay !== 'sombra') return false;
    const ten = this.m.user.find((q) => q.pos === 10 && q.canAct && q.state !== 'bound');
    if (!ten || ref === e) return false;
    const s = this.form.side;
    if (!dc.cut) {
      // su calle: plano, por fuera del 12, a la altura que le toca respecto al 10
      const sx = ten.x + e.offX - ten.offX, sy = clamp(ten.y + e.offY - ten.offY, 1, 69);
      // si aún no ha llegado (la línea venía de otra forma), a la carrera
      if (dc.t < 0.6 && (Math.abs(sy - e.y) > 2 || Math.abs(sx - e.x) > 3)) { e.hustle(sx, sy, dt); return true; }
      // recto por su calle hasta ir lanzado (sin pasarse de la altura del balón)
      if (dc.t < SOMBRA_STRAIGHT || (e.vx < e.maxSpeed * 0.8 && dc.t < 0.6)) {
        const vx = e.x > ref.x - 1 ? Math.min(sp, Math.max(0, ref.vx)) : sp;
        e.steer(vx, clamp((sy - e.y) * 2, -2, 2), dt, 22);
        return true;
      }
      // y se lanza: aquí empieza el engaño
      dc.cut = true;
    }
    // a las manos del 10: al hombro de fuera, a su altura (un poco por delante de donde estará)
    const tx = ten.x + ten.vx * 0.3 - 0.4, ty = clamp(ten.y + ten.vy * 0.3 + s * 1.7, 1, 69);
    const dx = tx - e.x, dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 1.3) {
      // pegado a él: a su ritmo, como si fuera a por el balón
      e.steer(ten.vx + dx * 3, ten.vy + dy * 3, dt, 26);
      return true;
    }
    // la curva: el rumbo gira poco a poco hacia él (nunca hacia atrás)
    const want = clamp(Math.atan2(dy, dx), -1.75, 1.75);
    const cur = Math.atan2(e.vy, Math.max(0.5, e.vx));
    let da = want - cur;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    const a = cur + clamp(da, -SOMBRA_TURN * dt, SOMBRA_TURN * dt);
    const v = Math.min(sp, Math.max(e.maxSpeed * 0.6, d * 3));
    e.steer(Math.cos(a) * v, Math.sin(a) * v, dt, 26);
    return true;
  }

  /** Quién hace de señuelo: el 13 en la sombra y el delantero de fuera en el negro. */
  private isDecoy(call: PlayCall, e: Ent) {
    return call === 'sombra' ? e.pos === 13 : call === 'negro' && e === this.pods[0]?.outside;
  }

  /** Líneas de carrera de la jugada pedida. */
  private playSpot(e: Ent, ref: Ent): { x: number; y: number } | null {
    const p = this.play;
    if (!p?.active) return null;
    const s = this.form.side;
    if (p.call === 'rojo' || p.call === 'negro') {
      // la punta la tiene (o le va): el de fuera se lanza un poco hacia dentro; en el negro, el 10 espera detrás de ella
      const pod = this.pods[0];
      if (!pod || ref !== pod.tip) return null;
      if (e === pod.outside) return { x: ref.x - POD_DIVE.back, y: ref.y + pod.out * POD_DIVE.lat };
      if (e.pos === 10 && p.call === 'negro') return { x: ref.x - 2.8, y: ref.y + s * 0.4 };
      return null;
    }
    if (p.call === 'fuenlabrada' && ref.pos === 10) {
      // la tripleta entra lanzada por fuera del 10: la punta recibe, el interior pegado y el de fuera más abierto
      const pod = this.pods[0], back = 1.4, lat = 4.6;
      if (e === pod?.tip) return { x: ref.x - back, y: ref.y + s * lat };
      if (e === pod?.inside) return { x: ref.x - back - POD_IN.back, y: ref.y + s * (lat - POD_IN.lat) };
      if (e === pod?.outside) return { x: ref.x - back - POD_OUT.back, y: ref.y + s * (lat + POD_OUT.lat) };
    }
    if (p.call === 'cruz') {
      // el 12 la tiene (o le va) y se lanza hacia dentro: el 10 se redobla por su espalda, hacia fuera, y el 13 espera
      // abierto y hondo para el pase que sale del redoble
      // (antes, el 12 viene algo hondo y cerca del 10: pases cortos, que el redoble sea rápido antes de que suba la defensa)
      if (ref.pos === 10 && !p.looped && e.pos === 12) return { x: ref.x - 2.2, y: ref.y + s * 4.5 };
      if (ref.pos === 12 && !p.looped) {
        if (e.pos === 10) return { x: ref.x - 2.4, y: ref.y + s * 2.2 };
        if (e.pos === 13) return { x: ref.x - 4, y: ref.y + s * 7.5 };
      }
      if (ref.pos === 10 && p.looped && e.pos === 13) return { x: ref.x - 3, y: ref.y + s * 5.5 };
    }
    if (p.call === 'sombra' && ref.pos === 10) {
      // el 12 se queda detrás, hondo, y se abre un poco: el 13 se cruza por delante de él (sombraDecoy) y el 12 la
      // recibe por su espalda
      if (e.pos === 12) return { x: ref.x - 4.2, y: ref.y + s * 6.8 };
    }
    if (p.call === 'zaguero') {
      // con el 10 se acerca por detrás de los centros; en cuanto le va al 12 se lanza entre los dos
      if (ref.pos === 10 && e.pos === 15) return { x: ref.x - 4.6, y: ref.y + s * 9.5 };
      if (ref.pos === 12 && e.pos === 15) return { x: ref.x - 1.7, y: ref.y + s * 3.6 };
      if (ref.pos === 12 && e.pos === 13) return { x: ref.x - 3, y: ref.y + s * 8.5 };
    }
    return null;
  }

  /**
   * A quién le toca recibir según la jugada pedida, que es a quien la da el pase rápido. Del 9, a la punta o al 10; de la
   * punta, al delantero de fuera (rojo) o al 10 (negro); del 10, al siguiente (heineken y zaguero), al 12 por la espalda
   * del 13 (sombra) o al 12 y, cuando se la devuelve, al 13 (cruz); del 12, al 15 que se lanza (zaguero), de vuelta al 10
   * que se redobla (cruz) o al siguiente.
   */
  private designated(): Ent | null {
    const c = this.carrier;
    const p = this.play;
    if (!c || !p?.active) return null;
    const get = (n: number) => this.m.user.find((e) => e.pos === n && e.canAct && e.state !== 'bound') || null;
    const pod = this.pods[0];
    // desde la base (el 9, o el saltador y el maul, que se la dan a él): a la punta o al 10
    if (c.pos === 9 || c === this.jumper) return p.call === 'rojo' || p.call === 'negro' ? pod?.tip ?? null : get(10);
    if (c === pod?.tip) return p.call === 'negro' ? get(10) : p.call === 'rojo' ? this.podOut(pod) : null;
    if (c.pos === 10) return p.call === 'fuenlabrada' ? pod?.tip ?? null : p.call === 'cruz' ? get(p.looped ? 13 : 12) : isPodPlay(p.call) ? null : get(12);
    if (c.pos === 12) return p.call === 'zaguero' ? get(15) : p.call === 'heineken' ? (get(13) || this.openWing(c)) : p.call === 'cruz' && !p.looped ? get(10) : null;
    if ((c.pos === 13 || c.pos === 15) && p.call === 'heineken') return this.openWing(c);
    return null;
  }

  /**
   * El de fuera de la tripleta, si sigue ahí para el rojo: de pie, hacia fuera de la punta (nunca hacia donde vino el
   * balón), sin pase adelantado y cerca. Si no, no hay rojo.
   */
  private podOut(pod: Pod, near = 8): Ent | null {
    const o = pod.outside, tip = pod.tip;
    return o && o.canAct && o.state !== 'bound' && (o.y - tip.y) * pod.out > 0.3 && !this.isForward(tip, o) && o.dist(tip.x, tip.y) < near ? o : null;
  }

  /** Jugada de delanteros (rojo o negro) que ya no se juega: se olvida y queda solo la de la línea, si la había. */
  private dropPodPlay() {
    const p = this.play;
    if (!p?.active || (p.call !== 'rojo' && p.call !== 'negro')) return;
    p.active = false;
    this.podAuto = null;
    this.wakeLures();
  }

  /** La punta de la tripleta: rojo (al de fuera, que entra lanzado), negro (por detrás al 10) o, si ya le tienen, choca. */
  private podCall(tip: Ent, pod: Pod) {
    const m = this.m;
    const p = this.play;
    const asked = !!p?.active && isPodPlay(p.call);
    const call: PlayCall = asked && p!.call === 'negro' ? 'negro' : 'rojo';
    if (asked) p!.active = false;
    const danger = m.opp.some((d) => d.canAct && d.dist(tip.x, tip.y) < (asked ? 1.1 : 2.3) && d.x > tip.x - 0.6);
    if (danger) { m.float('¡SE CHOCA!', tip.x, tip.y, '#FFD54F'); return; }
    let to: Ent | null = null;
    if (call === 'negro') {
      const ten = m.user.find((e) => e.pos === 10 && e.canAct);
      if (ten && !this.isForward(tip, ten) && ten.dist(tip.x, tip.y) < 14) to = ten;
    }
    // rojo: siempre hacia fuera; si no hay nadie fuera, no hay pase (y nunca al de dentro)
    if (!to) to = this.podOut(pod);
    if (!to) { m.float('¡SE CHOCA!', tip.x, tip.y, '#FFD54F'); return; }
    const used: PlayCall = to.pos === 10 ? 'negro' : 'rojo';
    m.float(playLabel(used, this.gqj), tip.x, tip.y, used === 'negro' ? '#DDDDDD' : '#FF5252');
    this.pass(to);
    if (used === 'rojo') { this.crasher = to; this.crashTap = -1e9; }
  }

  private updateDefense(dt: number) {
    const m = this.m;
    const b = m.ball;
    const L = this.L;
    const mul = this.rivalPace;
    if (this.reactT > 0 || this.atBase) {
      if (!this.atBase) this.reactT -= dt;
      const mm = this.maul;
      for (const d of m.opp) {
        if (!d.canAct || this.inMaul(d) || this.pack.includes(d)) continue;
        const t = this.form.targets.get(d);
        // se alinea; con el maul en marcha, recula con él
        if (t) d.moveTo(mm ? this.maulLine(mm, d) : t.x, t.y, d.maxSpeed * (mm ? 1.1 : DEF_REALIGN), dt, mm ? 20 : 30, mm ? undefined : 4.6);
      }
      return;
    }
    this.updateLures(dt);
    const target = this.carrier && b.holder === this.carrier ? this.carrier : null;
    const focusX = target ? target.x : (this.kickLand?.x ?? b.x);
    const focusY = target ? target.y : (this.kickLand?.y ?? b.y);
    this.chaseT -= dt;
    if (this.chaseT <= 0) {
      this.chaseT = 0.2;
      this.remark();
      // en las fases sin jugada pedida (carrera improvisada) sale otro más a por el portador desde nivel 6; con jugada,
      // como siempre, para que el engaño siga funcionando
      const n = m.director?.hunt ? 5 : L >= 13 ? 3 : L >= 8 || (L >= 6 && !this.play) ? 2 : 1;
      const near = m.opp.filter((d) => d.canAct && d.state !== 'bound' && !this.lures.has(d)).sort((a, c) => a.dist(focusX, focusY) - c.dist(focusX, focusY));
      // 1 contra 1: placa primero el defensor que marca al portador; los demás siguen a su hombre
      const own = target ? near.find((d) => d.mark === target && d.dist(target.x, target.y) < 14) : undefined;
      const extra = b.state === 'air' || b.state === 'loose' ? n + 1 : n;
      this.chasers = own ? [own, ...near.filter((d) => d !== own).slice(0, extra - 1)] : near.slice(0, extra);
    }
    const lineSpeed = 1.8 + Math.min(L, 16) * 0.32;
    for (const d of m.opp) {
      if (!d.canAct) continue;
      const sp = d.maxSpeed * mul;
      if (b.state === 'air' || b.state === 'loose') {
        if (this.chasers.includes(d) || d.pos === 15 || d.pos === 11 || d.pos === 14) {
          d.moveTo(b.state === 'air' && this.kickLand ? this.kickLand.x : b.x, b.state === 'air' && this.kickLand ? this.kickLand.y : b.y, sp, dt);
        } else d.moveTo(Math.max(d.x, b.x + 6), d.y + (b.y - d.y) * 0.2, sp * 0.7, dt);
        continue;
      }
      const lure = this.lures.get(d);
      if (lure) {
        // ha picado: a por quien no lleva el balón, o clavado en el sitio dudando
        if (lure.fast && lure.to?.canAct) {
          // sombra: se tira a tope a donde el 13 se junta con el 10 (por delante de su hombro de fuera)
          const ten = m.user.find((e) => e.pos === 10 && e.canAct);
          const at = ten ?? lure.to;
          d.moveTo(at.x + 1.6, at.y + this.form.side * 2.4, sp, dt);
        } else if (lure.to && lure.to.canAct) d.moveTo(lure.to.x + 0.9, lure.to.y, Math.min(sp, lineSpeed), dt); else d.steer(-0.5, 0, dt, 12);
        continue;
      }
      if (b.state === 'pass' && b.pass) {
        // la defensa se desliza hacia el receptor
        const r = b.pass.to;
        if (d.mark === r || this.chasers.includes(d)) { d.moveTo(r.x + 0.8, r.y, sp, dt); continue; }
      }
      // zaguero: con gente libre por fuera del balón no se tira a por quien lo lleva; se va cerrando hacia el último de la línea
      const ref = target ?? (b.state === 'pass' ? b.pass?.to : null);
      if (d.pos === 15 && ref && d.dist(ref.x, ref.y) > 8) {
        const s = this.form.side;
        const wide = m.user.filter((a) => a !== ref && a.canAct && a.pos >= 11 && (a.y - ref.y) * s > 4 && ref.x - a.x < 12).sort((a, c) => (c.y - a.y) * s)[0];
        const beaten = d.x - ref.x < 9 && !m.opp.some((o) => o !== d && o.canAct && o.x > ref.x + 0.3 && Math.abs(o.y - ref.y) < 10);
        if (wide && !beaten) { d.moveTo(Math.max(ref.x + 10, d.x - 6), ref.y + (wide.y - ref.y) * 0.35, sp * 1.05, dt); continue; }
      }
      if (!target) { d.moveTo(d.x, d.y, sp * 0.3, dt); continue; }
      if (this.chasers.includes(d)) {
        // a por él sin frenar al llegar (si no, por detrás se quedaba a un metro a su ritmo y nunca le placaba)
        const t = clamp(d.dist(target.x, target.y) / sp, 0, 0.7);
        d.moveTo(target.x + target.vx * t, target.y + target.vy * t, sp, dt, 14, CHASE_ARRIVE);
      } else if (d.pos === 15) {
        // zaguero: si rompen la línea (o el balón ya está cerca) sale a placar con ángulo de cierre
        const beaten = !m.opp.some((o) => o !== d && o.canAct && o.x > target.x + 0.3 && Math.abs(o.y - target.y) < 10);
        if (beaten || d.x - target.x < 16) {
          const t = clamp(d.dist(target.x, target.y) / (sp * 1.05), 0, 1.0);
          d.moveTo(target.x + target.vx * t, target.y + target.vy * t, sp * 1.05, dt, 14, CHASE_ARRIVE);
        } else {
          d.moveTo(Math.min(100, Math.max(target.x + 13, d.x - 3)), target.y * 0.65 + 35 * 0.35, sp * 0.85, dt); // como mucho, en su línea
        }
      } else if (d.mark && d.mark.canAct) {
        const mk = d.mark;
        const near = d.dist(target.x, target.y) < 10;
        // frente a su hombre, cerrando por dentro (hacia el balón) y subiendo para placarle si recibe
        const gapX = clamp(mk.dist(target.x, target.y) * 0.12, 1.2, 3.5);
        // (sin pasarse de la línea del balón: si su hombre viene hondo, le espera a esa altura)
        const tx = Math.max(mk.x + gapX, target.x + 0.4);
        const ty = mk.y + Math.sign(target.y - mk.y) * 0.8;
        d.moveTo(tx, ty, near ? sp : Math.min(sp, lineSpeed), dt);
      } else {
        d.moveTo(target.x + 3, target.y + (d.y - target.y) * 0.8, sp * 0.8, dt);
      }
    }
  }

  /**
   * Engaño de la jugada en marcha. Rojo: van a por la punta. Negro: van a por la punta y a por el de fuera, que se lanza.
   * Fuenlabrada: el 10 deja clavados a los de la tripleta. Sombra: cuando el 13 se lanza hacia el 10 se van con él el
   * del 12, el suyo (casi siempre) y a veces el del 10. Cruz: cuando el 12 la recibe y se lanza hacia dentro, se van a por él los del 12 y del
   * 10, y el del 13 (a veces) se va a por el 10 que sale del redoble y deja solo al 13. Zaguero: los centros fijan a los
   * suyos y se llevan al del 15. Cuanto mejor defiende el rival, menos pica.
   */
  private updateLures(dt: number) {
    for (const [d, l] of this.lures) if ((l.t -= dt) <= 0 || !d.canAct) this.lures.delete(d);
    const p = this.play;
    if (!p?.active || this.lured === p) return;
    const m = this.m, pod = this.pods[0];
    // cruz: se van a por el 12 cuando le llega el balón y se lanza hacia dentro
    if (p.call === 'cruz' && this.carrier?.pos !== 12 && !(m.ball.state === 'pass' && m.ball.pass?.to.pos === 12)) return;
    // sombra: pican cuando el 13, ya lanzado, se mete por dentro del 12 camino del 10
    if (p.call === 'sombra') {
      const d13 = m.user.find((e) => e.pos === 13), d12 = m.user.find((e) => e.pos === 12), s = this.form.side;
      if (!this.decoy?.cut || !d13 || (d12 && (d13.y - d12.y) * s > 0)) return;
    }
    this.lured = p;
    const get = (n: number) => m.user.find((e) => e.pos === n && e.canAct) ?? null;
    const chance = clamp(0.92 - this.L * 0.05, 0.4 - 0.2 * m.edge, 0.85);
    const fool = (k: number, to: ((a: Ent) => Ent | null) | null, ...marked: (Ent | null | undefined)[]) => {
      for (const a of marked) for (const d of m.opp) if (a && d.mark === a && m.rng.chance(chance * k)) this.lures.set(d, { to: to && to(a), t: Infinity, by: p, fast: p.call === 'sombra' });
    };
    if (p.call === 'sombra') { fool(1, () => get(13), get(12), get(13)); fool(0.5, () => get(13), get(10)); }
    else if (p.call === 'cruz') { fool(1, () => get(12), get(12), get(10)); fool(0.7, () => get(10), get(13)); }
    else if (p.call === 'zaguero') { fool(0.7, null, get(12), get(13)); fool(0.6, () => get(13), get(15)); }
    else if (!pod) return;
    else if (p.call === 'rojo') { fool(1, () => pod.tip, pod.tip, pod.inside); fool(0.8, (a) => a, get(10)); }
    else if (p.call === 'negro') { fool(1, () => pod.tip, pod.tip, pod.inside, get(10)); fool(1, (a) => a, pod.outside); }
    else if (p.call === 'fuenlabrada') fool(1, null, pod.tip, pod.inside, pod.outside);
  }

  /** Jugada acabada (la ha recibido el bueno): los que habían picado reaccionan enseguida, antes cuanto mejor es el rival. */
  private wakeLures() {
    const t = clamp(0.8 - this.L * 0.05, 0.25, 0.65);
    for (const l of this.lures.values()) if (l.by !== this.play || !this.play.active) l.t = Math.min(l.t, t);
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
      const p = clamp(0.62 + (c.attr.speed - d.attr.tackling) * 0.04 - (this.L - 5) * 0.015, 0.35 - 0.15 * m.edge, 0.92);
      if (rng.chance(p)) {
        d.state = 'stunned'; d.timer = 0.9;
        m.float('¡FINTA!', c.x, c.y, '#7CFC6A');
        m.highlight('finta');
        m.log.dodges++;
        sfx.dodge();
        return;
      }
    }
    const pT = clamp(0.67 + (d.attr.tackling - c.attr.strength) * 0.05 + (this.L - 5) * 0.025 - (c.attr.speed - 6) * 0.015, m.director?.hunt ? 0.8 : 0.22, 0.93 + 0.04 * m.edge);
    if (rng.chance(pT)) {
      // pegado a la banda y yendo hacia fuera (o placado desde dentro): el placaje le saca del campo
      const near = Math.min(c.y, 70 - c.y), out = c.y < 35 ? -1 : 1;
      const outward = c.vy * out > 0.5 || (d.y - c.y) * out < -0.3;
      if (near < TOUCH_PUSH && outward && rng.chance(clamp(0.55 + (d.attr.strength - c.attr.strength) * 0.05 + (1 - near / TOUCH_PUSH) * 0.3, 0.3, 0.92))) {
        c.state = 'down'; c.timer = 1.2; c.y = out < 0 ? -0.6 : 70.6; c.vx *= 0.3; c.vy = 0;
        d.state = 'down'; d.timer = 0.9; d.y = c.y - out * 0.7;
        sfx.tackle();
        m.float('¡FUERA!', c.x, c.y, '#FFFFFF');
        m.log.tackled++;
        this.touchOut(c.x, out < 0 ? 'top' : 'bottom', false);
        return;
      }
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
      m.highlight('placaje');
      m.log.brokenTackles++;
      sfx.dodge();
      crowd.react('ooh', 0.6);
    }
  }

  // ------------------------------------------------------------------ ruck
  private startRuck(tackled: Ent, tackler: Ent) {
    const m = this.m;
    const x = tackled.x, y = tackled.y;
    this.sub = 'ruck';
    // la jugada en marcha se acaba aquí (la de la línea que iba detrás de un rojo sale de este ruck)
    this.play = null; this.cancelAuto(); this.lures.clear(); this.autoPass = null; this.drag = null; this.steerY = null;
    this.crasher = null; this.loopWait = null;
    m.ball.holder = tackled; m.ball.state = 'held';
    // el placador se queda en el suelo, en el ruck
    tackler.timer = Math.max(tackler.timer, RUCK_T + 0.4);
    // al ruck solo entra uno de cada equipo (además del placador y el placado)
    const attRun = m.user.filter((e) => e !== tackled && e.canAct && e.pos !== 9).sort((a, b) => a.dist(x, y) - b.dist(x, y)).slice(0, 1);
    const defRun = m.opp.filter((e) => e !== tackler && e.canAct).sort((a, b) => a.dist(x, y) - b.dist(x, y)).slice(0, 1);
    // los demás se colocan ya para la fase siguiente (la misma forma que tendrán al salir el balón). En el primer ruck
    // de la posesión, primero se gana y luego se eligen las dos jugadas; en los siguientes (y en el que sigue a una
    // tripleta de la touch reducida) sale la de la línea que ya estaba pedida. Si la última fue la SOMBRA, mientras se
    // elige los centros ya se ponen para ella (si se repite, el 13 sale desde su calle y se ve su carrera en banana)
    const again = this.rucks === 0 && !m.noPlays && !this.thenPlay && m.lineCall === 'sombra';
    const ask = this.askedCalls();
    const form = formation(m.user, m.opp, x, y, 1, 'ruck', m.lastSide, ask ? shapeFor(ask.pod, ask.line) : again ? shapeFor(m.podCall, 'sombra') : shapeFor(this.thenPlay));
    this.ruck = {
      t: 0, x, y, attFirst: null, defFirst: null, boost: 0, attRun, defRun, tackled, tackler, power: 0.55, taps: 0, flash: 0,
      form, choose: null, picked: null,
    };
  }

  /** Botones del panel de jugadas del primer ruck. */
  menuOpen() { return this.sub === 'ruck' && !!this.ruck?.choose; }
  inRuck() { return this.sub === 'ruck'; }

  /** Ayudas de controles en pantalla (Ajustes > Mostrar controles; de serie, apagadas). */
  get hints() { return this.m.cfg.settings.showHints; }

  private buildChoice() {
    if (this.choiceBtns.length) return;
    POD_PLAYS.forEach((call) => this.choiceBtns.push({ call, row: 0, b: { id: call, x: -999, y: -999, w: 40, h: CH.bh, label: playLabel(call, this.gqj) } }));
    LINE_PLAYS.forEach((call) => this.choiceBtns.push({ call, row: 1, b: { id: call, x: -999, y: -999, w: 40, h: CH.bh, label: playLabel(call, this.gqj) } }));
  }

  /**
   * Coloca el panel de jugadas: arriba (abajo están los mandos), estrecho y pegado a la pausa o al botón de JUGADAS,
   * en el lado que no tapa el balón (de serie, a la izquierda: por detrás de donde se ataca).
   */
  private layoutPanel(ctx: CanvasRenderingContext2D) {
    this.buildChoice();
    ctx.font = FONT;
    for (const cb of this.choiceBtns) cb.b.w = Math.max(34, Math.ceil(ctx.measureText(cb.b.label).width) + 10);
    const rows = [0, 1].map((i) => this.choiceBtns.filter((c) => c.row === i));
    const w = Math.max(160, ...rows.map((r) => r.reduce((sum, c) => sum + c.b.w, 0) + CH.gap * (r.length - 1))) + 8;
    const h = 13 + (CH.bh + 4) * 2 + 21;
    this.playsBtn.x = VIEW_W - this.playsBtn.w - 4;
    const y = HUD_H + 3;
    const xOf = (side: 1 | -1) => (side < 0 ? CH.left : this.playsBtn.x - 4 - w);
    const b = this.m.toScreen(this.m.ball.x, this.m.ball.y);
    const covers = (side: 1 | -1) => { const x = xOf(side); return b.sx > x - 14 && b.sx < x + w + 14 && b.sy - 26 < y + h + 4; };
    const other = (this.panel.side < 0 ? 1 : -1) as 1 | -1;
    const side = covers(this.panel.side) && !covers(other) ? other : this.panel.side;
    const x = xOf(side);
    this.panel = { x, y, w, h, side };
    rows.forEach((r, i) => {
      let bx = x + 4;
      for (const c of r) { c.b.x = bx; c.b.y = y + 13 + i * (CH.bh + 4); c.b.h = CH.bh; bx += c.b.w + CH.gap; }
    });
    this.closeBtn.x = x + w - 18; this.closeBtn.y = y + 1;
  }

  /** Jugadas pedidas para el próximo ruck (lo que falte, como en el panel: la de serie o las últimas). */
  private askedCalls(): { pod: PlayCall; line: PlayCall } | null {
    const a = this.m.askedPlays;
    if (!a || (!a.pod && !a.line)) return null;
    return { pod: a.pod ?? this.m.podCall, line: a.line ?? (a.pod ? DEFAULT_LINE : this.m.lineCall) };
  }

  /** Se puede pedir jugada: con el balón en juego o en el ruck (no en las lecciones sin jugadas). */
  private get canAsk() { return !this.m.noPlays && (this.sub === 'live' || this.sub === 'ruck' || this.sub === 'setup'); }

  /** Botón JUGADAS: abre o cierra el panel; con el del primer ruck abierto, lo cierra y el balón sale ya. */
  private togglePlays() {
    if (this.sub === 'ruck' && this.ruck?.choose) { this.quickPlay(); return; }
    this.asking = !this.asking;
    sfx.click();
  }

  /** Pide (o quita, si se toca otra vez) una jugada para el próximo ruck. Con las dos pedidas, el panel se cierra. */
  private askChoice(call: PlayCall) {
    const m = this.m;
    const a = m.askedPlays ?? (m.askedPlays = { pod: null, line: null });
    if (isPodPlay(call)) a.pod = a.pod === call ? null : call; else a.line = a.line === call ? null : call;
    sfx.click();
    const s = this.askedCalls();
    if (!s) m.askedPlays = null;
    // en pleno ruck los jugadores ya se van a su sitio para ellas
    const r = this.ruck;
    if (r && !r.choose && s) r.form = formation(m.user, m.opp, r.x, r.y, 1, 'ruck', m.lastSide, shapeFor(s.pod, s.line));
    if (a.pod && a.line) {
      this.asking = false;
      m.float(`${playLabel(a.pod, this.gqj)} > ${playLabel(a.line, this.gqj)}`, m.ball.x, m.ball.y, '#FFD54F');
    }
  }

  /** Toque con el panel pedido a mano abierto: true si era suyo (botones, cerrar o el propio panel). */
  private panelDown(x: number, y: number) {
    const p = this.panel;
    if (hit(this.closeBtn, x, y, 5)) { this.asking = false; sfx.click(); return true; }
    for (const cb of this.choiceBtns) if (hit(cb.b, x, y, 2)) { this.askChoice(cb.call); return true; }
    return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
  }

  /** Elige una jugada en el panel: los jugadores se van ya a su sitio para ella. */
  private setChoice(call: PlayCall) {
    const r = this.ruck, ch = r?.choose;
    if (!r || !ch) return;
    if (isPodPlay(call)) ch.pod = call; else ch.line = call;
    r.form = formation(this.m.user, this.m.opp, r.x, r.y, 1, 'ruck', this.m.lastSide, shapeFor(ch.pod, ch.line ?? (this.m.lineCall === 'sombra' ? 'sombra' : null)));
    sfx.click();
    if (ch.pod && ch.line) this.closeChoice();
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
    sfx.click();
    if (r.won) this.releaseRuck(r);
  }

  /** Ruck ganado: el 9 saca con la jugada elegida (o la que iba detrás de la tripleta). */
  private releaseRuck(r: Ruck) {
    this.sub = 'dead';
    this.ruck = null;
    // la línea que viene de la touch reducida no gasta el primer ruck: el panel sale en el siguiente
    const next: UserBallOpts = { rucks: this.rucks + (this.rucks === 0 && !r.picked && this.thenPlay ? 0 : 1), prog: this.prog };
    const asked = r.picked ? null : this.askedCalls();
    if (r.picked) { next.play = r.picked.pod; next.then = r.picked.line; }
    else if (asked) {
      // las pedidas con el botón de JUGADAS mandan sobre la que iba detrás
      next.play = asked.pod; next.then = asked.line;
      this.m.podCall = asked.pod; this.m.lineCall = asked.line; this.m.playsChosen++;
    } else if (this.thenPlay) next.play = this.thenPlay;
    this.m.askedPlays = null;
    this.m.userBall(r.x, r.y, 'ruck', false, next);
  }

  /** Con el panel del primer ruck abierto también se puede jugar rápido sin elegir nada: pase, patada o joystick. */
  private choiceDown(x: number, y: number, id: number) {
    // la X lo cierra y el balón sale ya, sin jugada (para aprovechar un hueco)
    if (hit(this.closeBtn, x, y, 5)) { this.quickPlay(); return; }
    for (const cb of this.choiceBtns) if (hit(cb.b, x, y, 2)) { this.setChoice(cb.call); return; }
    const p = this.panel;
    if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return;
    if (hit(this.passL, x, y) || hit(this.passR, x, y) || hit(this.kickBtn, x, y)) { this.quickPlay()?.pointerDown(x, y, id); return; }
    // el joystick se arma ya, pero el balón sale solo al arrastrar (un toque suelto no lo saca)
    if (!this.joy && this.inJoy(x, y)) this.joy = { id, x, y, nx: 0, ny: 0, target: null };
  }

  /** Sale el balón del primer ruck sin jugada (aprovechar el hueco). Devuelve la jugada nueva, ya en vivo. */
  private quickPlay(): OpenPlay | null {
    const r = this.ruck;
    if (!r?.choose) return null;
    r.choose = null; r.picked = null;
    sfx.click();
    this.releaseRuck(r);
    const nm = this.m.mode;
    return nm instanceof OpenPlay && nm !== this ? nm : null;
  }

  private choiceTap(x: number, y: number) {
    const ch = this.ruck?.choose;
    if (!ch) return;
    for (const cb of this.choiceBtns) {
      if (hit(cb.b, x, y, 2)) { this.setChoice(cb.call); return; }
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
    const mul = this.rivalPace;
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
    if (nine) nine.hustle(r.x - 1.3, r.y, dt, 1.05);
    // el resto no entra al ruck: se va a la carrera a su sitio para la fase siguiente, detrás del balón
    for (const e of m.user) {
      if (e === nine || !e.canAct || r.attRun.includes(e) || e === r.tackled) continue;
      const t = r.form.targets.get(e);
      if (t) e.hustle(t.x, t.y, dt); else e.steer(0, 0, dt, 6);
    }
    // la defensa se alinea delante del ruck
    for (const e of m.opp) {
      if (!e.canAct || r.defRun.includes(e)) continue;
      const t = r.form.targets.get(e);
      if (!t) { e.steer(0, 0, dt, 6); continue; }
      e.moveTo(t.x, t.y, e.maxSpeed * DEF_REALIGN, dt, 30, 4.6);
    }
    if (r.choose) return;

    // Pulso (el ruck dura la mitad que antes, así que todo va al doble)
    r.flash = Math.max(0, r.flash - dt * 4);
    const L = Math.min(this.L, 17);
    const defIn = r.defFirst !== null ? 1 : 0.35;
    const attIn = r.attFirst !== null ? 1 : 0;
    const jackal = r.defRun[0];
    const jk = jackal ? ((jackal.attr.tackling + jackal.attr.strength) / 2 - r.tackled.attr.strength) * 0.01 : 0;
    r.power = clamp(r.power - (0.06 + L * 0.019 + jk) * 2 * defIn * dt + 0.09 * attIn * dt, 0, 1);
    if (r.t < RUCK_T) return;

    // Resolución del ruck
    const rng = m.rng;
    const p = r.power;
    // ganado por poco (el balón sale lento), a veces el jackal llega igual
    const pTurn = p >= 0.55 ? 0 : p >= 0.5 ? 0.12 : p < 0.3 ? 0.75 : 0.25;
    const defWins = p < 0.5;
    const pPenFor = p >= 0.75 ? 0.06 : 0.02;
    const pPenAgainst = defWins ? 0.3 : 0.005;
    // ataque atascado: si en un buen rato no se han ganado metros, el jackal acaba llegando aunque se gane el pulso
    const stalled = !m.director && this.prog.t > STALL_T
      && rng.chance(clamp(0.3 + (this.prog.t - STALL_T) * 0.03, 0.3, 0.7) * clamp(0.75 + this.L * 0.035, 0.8, 1.2));
    const thief = r.defFirst !== null && r.defRun[0] ? r.defRun[0] : r.tackler;
    const roll = rng.next();
    this.sub = 'dead';
    this.ruck = null;
    if (roll < pPenFor) {
      this.endPlay(0.4, () => { sfx.whistle(); crowd.react('cheer', 0.6); m.penalty(r.x, r.y, 'Fuera de juego en el ruck'); });
    } else if (roll < pPenFor + pPenAgainst) {
      m.log.rucksLost++; m.log.penaltiesConceded++;
      this.endPlay(0.4, () => {
        sfx.whistle(); sfx.boo();
        m.stats.turnoversLost++;
        m.banner('GOLPE EN CONTRA', 'No soltar el balón', 1.4, '#FF7043', () => m.oppBall(r.x, 'penalty', true));
      });
    } else if (stalled || rng.chance(pTurn)) {
      m.stats.turnoversLost++;
      m.log.rucksLost++;
      sfx.bad();
      this.endPlay(0.2, () => m.banner('¡BALÓN PERDIDO!', `Jackal de ${shortName(thief.p)}`, 1.3, '#FF7043', () => m.oppBall(r.x, 'turnover')));
    } else {
      m.phase++;
      m.log.rucksWon++;
      if (this.rucks === 0 && !this.m.noPlays && !this.thenPlay) {
        // primer ruck de la posesión, ganado: ahora se eligen las dos jugadas (el reloj se para) y luego sale. Si ya
        // estaban las dos pedidas con el botón de JUGADAS, sale directamente con ellas; si había una, viene marcada
        const a = m.askedPlays;
        m.askedPlays = null;
        this.asking = false;
        if (a?.pod && a.line) {
          m.podCall = a.pod; m.lineCall = a.line; m.playsChosen++;
          r.picked = { pod: a.pod, line: a.line };
          sfx.good();
          this.releaseRuck(r);
          return;
        }
        this.sub = 'ruck';
        this.ruck = r;
        r.won = true;
        r.choose = { pod: a?.pod ?? null, line: a?.line ?? null, t: 0 };
        this.buildChoice();
        sfx.good();
        return;
      }
      // rucks siguientes: sale la jugada de la línea que iba detrás de la tripleta (si la hay)
      this.releaseRuck(r);
    }
  }

  private endPlay(delay: number, cb: () => void) {
    this.sub = 'dead';
    this.deadT = delay;
    this.deadCb = cb;
    this.m.timeScale = 1;
    this.kickAim = false;
    this.cancelAuto(); this.autoPass = null;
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
    // cruz: si el 10 aún no ha pasado por detrás del 12, el pase sale en cuanto pase (como mucho, un segundo)
    if (forward && this.play?.active && this.play.call === 'cruz' && !this.play.looped && c.pos === 12 && target.pos === 10) {
      this.loopWait = { to: target, t: 1.5 };
      return;
    }
    if (forward && m.cfg.settings.forwardPassRule === 'block') {
      m.float('¡ADELANTADO!', c.x, c.y, '#FF5252');
      m.log.forwardPasses++;
      sfx.bad();
      return;
    }
    // rojo / negro: solo siguen si el balón va de la base a la punta (o del saltador al 9); si sale por otro lado o la
    // punta la suelta, la jugada de delanteros se olvida y queda la de la línea
    const pod0 = this.pods[0];
    if (!(target === pod0?.tip && c !== pod0.tip) && !(toBase && target.pos === 9)) this.dropPodPlay();
    this.release();
    this.loseCarrier();
    this.cancelAuto(); this.autoPass = null;
    // tripleta -> línea: en cuanto el balón va al 10 arranca la jugada de la línea que iba encadenada (en la
    // fuenlabrada no: el 10 la recibe para dársela a la tripleta, y la línea sale del ruck siguiente)
    if (target.pos === 10 && this.thenPlay && !(this.play?.active && this.play.call === 'fuenlabrada')) {
      this.play = { call: this.thenPlay, active: true };
      this.thenPlay = null;
    }
    this.lastPasser = c;
    m.log.passes++;
    if (forward) m.log.forwardPasses++;
    b.state = 'pass';
    b.holder = null;
    const dur = clamp(dist / PASS_V, 0.14, 0.9);
    // el balón va recto a donde va a coger el pase el receptor (su carrera mientras vuela es fija: se prevé entera), así
    // no hace la curva persiguiéndole cuando acelera
    const { x: ex, y: ey } = toBase ? { x: target.x, y: target.y } : this.catchPoint(target, b.x, dur);
    b.pass = { from: c, to: target, t: 0, dur, sx: b.x, sy: b.y, ex, ey, forward, toBase, tight: m.opp.some((d) => d.canAct && d.dist(c.x, c.y) < 2) };
    this.passChecked.clear();
    this.jogT = 0;
    this.steerY = null;
    sfx.pass();
  }

  /**
   * Dónde coge el pase el receptor: repite paso a paso la carrera que hace mientras vuela el balón (la del receptor en
   * updateLive: acelera hacia delante sin pasarse mucho de donde se soltó, y lo de lado se le va apagando).
   */
  private catchPoint(e: Ent, sx: number, dur: number) {
    const h = Math.max(1 / 240, this.stepDt);
    let x = e.x, y = e.y, vx = e.vx, vy = e.vy;
    const min = e.maxSpeed * (dur > 0.6 ? RECEIVE_MIN - 0.1 : RECEIVE_MIN), acc = 18 * h;
    for (let t = 0; t < dur - 1e-6; t += h) {
      const left = Math.max(0.05, dur - t);
      const dvx = Math.min(e.maxSpeed, Math.max((sx - x) / left, min)), dvy = vy * 0.85;
      const ax = dvx - vx, ay = dvy - vy, a = Math.hypot(ax, ay);
      if (a > acc) { vx += (ax / a) * acc; vy += (ay / a) * acc; } else { vx = dvx; vy = dvy; }
      x += vx * h; y += vy * h;
    }
    return { x, y: clamp(y, -6, 76) };
  }

  private updatePass(dt: number) {
    const m = this.m;
    const b = m.ball;
    const pf = b.pass!;
    pf.t += dt;
    const k = Math.min(1, pf.t / pf.dur);
    // recto al punto fijado y, en el último tramo, a las manos del receptor
    const rc = pf.to, hx = rc.x + rc.facing * 0.2, fx = pf.ex + rc.facing * 0.2;
    const blend = k > 0.85 ? (k - 0.85) / 0.15 : 0;
    b.x = pf.sx + (fx - pf.sx) * k + (hx - fx) * blend * k;
    b.y = pf.sy + (pf.ey - pf.sy) * k + (rc.y - pf.ey) * blend * k;
    b.z = 0.9 + Math.sin(k * Math.PI) * Math.min(1.6, pf.dur * 2.4);
    // Intercepción
    for (const d of m.opp) {
      if (!d.canAct || this.passChecked.has(d)) continue;
      if (Math.hypot(d.x - b.x, d.y - b.y) < 1.0 && b.z < 2.2) {
        this.passChecked.add(d);
        // quien está encima del que pasa, o llega a la vez que el balón al que recibe, viene a placar: casi nunca la corta
        // (igual que quien ha picado con el señuelo: va lanzado a placar a otro)
        const tackling = k < 0.2 || k > 0.8 || this.lures.has(d) ? 0.25 : 1;
        // (el balón va recto por delante del receptor, más cerca de la defensa que cuando le perseguía: se corta algo menos)
        if (m.rng.chance(clamp(0.1 + (this.L - 5) * 0.025 + (d.attr.catching - 5) * 0.02, 0.04, 0.35) * tackling * 0.7)) {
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
      sfx.whistle(); sfx.groan(0.5);
      b.state = 'loose'; b.vx = 2; b.vy = 0; b.vz = 0; b.z = 0.3;
      m.float('¡ADELANTADO!', r.x, r.y, '#FF5252');
      this.endPlay(0.6, () => m.banner('¡PASE ADELANTADO!', `${shortName(r.p)} estaba por delante del pasador · melé rival`, 1.6, '#FF7043', () => m.scrum(b.x, b.y, false)));
      return;
    }
    const pressure = m.opp.some((d) => d.canAct && d.dist(r.x, r.y) < 2.2);
    const dist = Math.hypot(pf.sx - r.x, pf.sy - r.y);
    // se cae poco: un pase normal casi nunca; uno largo, forzado o con el rival encima, algo más (y peor con malas manos)
    const pDrop = (0.004 + (dist / 28) * 0.028 * Math.max(0, ((11 - pf.from.attr.passing) + (11 - r.attr.catching)) / 6) + (pressure ? 0.022 : 0)) * m.wfx.drop;
    if (!r.canAct || m.rng.chance(pDrop)) {
      // Avant: se le cae al receptor
      sfx.whistle(); sfx.groan(0.5);
      b.state = 'loose'; b.holder = null; b.vx = 3; b.vy = m.rng.range(-1, 1); b.vz = 1.5; b.z = 0.8;
      m.float('¡AVANT!', r.x, r.y, '#FF5252');
      m.log.passDrops++;
      const n = shortName(r.p);
      m.log.dropsBy[n] = (m.log.dropsBy[n] || 0) + 1;
      m.say('¡Pero agárrala, hombre!');
      this.endPlay(0.8, () => m.banner('AVANT', `Se le cae a ${n} · melé rival`, 1.3, '#FF7043', () => m.scrum(b.x, b.y, false)));
      return;
    }
    // buen pase para la repetición: el que acaba la jugada, o el que deja solo a quien la recibe (largo o con el rival encima)
    const alone = !m.opp.some((d) => d.canAct && d.dist(r.x, r.y) < 4);
    if (!pf.toBase && ((this.play?.active && this.playDone(this.play, r)) || (alone && (pf.tight || dist > 12)))) m.highlight('pase', pf.dur);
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
    this.play = null; this.cancelAuto();
    m.highlight('patada');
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
        if (b.kickedBy?.team === 0) m.highlight('recoge');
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
      if (e === this.carrier || !e.canAct || this.inMaul(e) || this.pack.includes(e)) continue;
      const s = this.screenOf(e);
      const d = Math.hypot(s.sx - x, s.sy - e.sprite.h / 2 - y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /** Alrededor del joystick en reposo. */
  private nearJoy(x: number, y: number) { return Math.hypot(x - JOY.x, y - JOY.y) < JOY.r + 22; }

  /** ¿Poner aquí el dedo saca el joystick? Toda la parte izquierda, menos en el maul (el campo empuja) y al apuntar la patada. */
  private inJoy(x: number, y: number) {
    if (this.nearJoy(x, y)) return true;
    if (this.maul) return false;
    return x < (this.kickAim ? 112 : VIEW_W * JOY_ZONE);
  }

  private startJoy(x: number, y: number, id: number) {
    // sobre un compañero: si se suelta sin arrastrar es un pase (en el sitio del joystick, no)
    const target = this.holding && !this.kickAim && !this.nearJoy(x, y) ? this.pickTeammate(x, y) : null;
    this.joy = { id, x, y, nx: 0, ny: 0, target };
  }

  private setJoy(x: number, y: number) {
    const j = this.joy;
    if (!j) return;
    if (j.target) {
      if (Math.hypot(x - j.x, y - j.y) <= JOY_TAP) return;
      j.target = null;
    }
    let dx = (x - j.x) / JOY.r, dy = (y - j.y) / JOY.r;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    j.nx = dx; j.ny = dy;
    if (Math.hypot(dx, dy) > 0.3) {
      if (this.sub === 'ruck' && this.ruck?.choose) { this.quickPlay()?.setJoy(x, y); return; }
      this.pickAndGo();
    }
  }

  private get holding() { return this.sub === 'live' && !!this.carrier && this.m.ball.holder === this.carrier; }

  pointerDown(x: number, y: number, id = 0) {
    const m = this.m;
    if (this.canAsk && hit(this.playsBtn, x, y, 4)) { this.togglePlays(); return; }
    if (this.asking && this.panelDown(x, y)) return;
    if (this.sub === 'ruck' && this.ruck?.choose) { this.choiceDown(x, y, id); return; }
    // joystick: sale donde se pone el dedo y manda al arrastrar (un toque suelto no saca el balón del ruck ni del maul).
    // Con él ya cogido, otro dedo en ese lado puede tocar a un compañero para pasársela
    if (this.sub === 'live' && !this.joy && this.inJoy(x, y)) { this.startJoy(x, y, id); return; }
    if (this.holding && !this.kickAim) {
      for (const [btn, side] of [[this.passL, -1], [this.passR, 1]] as const) {
        if (hit(btn, x, y)) {
          this.cancelAuto();
          this.userPass(this.bestOption(side));
          return;
        }
      }
    }
    if (this.maul) {
      // maul: tocar al 9 o a uno de la línea la saca; cualquier otro toque (el botón o el campo) empuja
      const t = hit(this.kickBtn, x, y) ? null : this.pickTeammate(x, y);
      if (!t) this.maulTap();
      else if (!this.drag) this.drag = { id, x, y, ty0: this.maul.y, t: performance.now(), moved: 0, flicked: false, target: t };
      return;
    }
    if (hit(this.kickBtn, x, y)) {
      if (this.holding) {
        this.kickAim = !this.kickAim;
        m.timeScale = this.kickAim ? 0.5 : 1;
        this.aim = null;
        this.cancelAuto();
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
    this.cancelAuto();
    const target = this.pickTeammate(x, y);
    this.drag = { id, x, y, ty0: this.carrier ? this.carrier.y : 35, t: performance.now(), moved: 0, flicked: false, target };
  }

  pointerMove(x: number, y: number, id = 0) {
    if (this.joy && id === this.joy.id) { this.setJoy(x, y); return; }
    // el dedo ya estaba puesto antes de tener el balón (al salir del ruck, por ejemplo): coge el joystick al moverse
    if (this.sub === 'live' && !this.joy && this.drag?.id !== id && this.aimId !== id && this.inJoy(x, y)) { this.startJoy(x, y, id); this.joy!.target = null; return; }
    if (this.kickAim && this.aiming && id === this.aimId) { this.aim = this.aimAt(x, y); return; }
    const d = this.drag;
    if (!d || d.id !== id) return;
    const dy = y - d.y;
    d.moved = Math.max(d.moved, Math.hypot(x - d.x, dy));
    if (d.moved > 9) d.target = null;
    // tocar a un compañero para pasársela no mueve al portador aunque el dedo tiemble un poco
    if (!this.carrier || d.target || this.maul) return;
    const el = performance.now() - d.t;
    if (!d.flicked && el < 200 && Math.abs(dy) > 22) { d.flicked = true; this.dodge(Math.sign(dy)); }
    if (Math.abs(dy) > 3) { this.steerY = clamp(d.ty0 + (dy / PX_Y) * 1.4, -2, 72); this.pickAndGo(); }
  }

  pointerUp(_x: number, _y: number, id = 0) {
    if (this.joy && id === this.joy.id) {
      const t = this.joy.target;
      this.joy = null;
      if (t && this.holding) this.userPass(t);
      return;
    }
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
    if (d.target && d.moved < 10) this.userPass(d.target);
  }

  key(code: string, down: boolean) {
    if (code === 'ArrowUp' || code === 'KeyW') { this.keys.up = down; if (down) this.pickAndGo(); }
    if (code === 'ArrowDown' || code === 'KeyS') { this.keys.down = down; if (down) this.pickAndGo(); }
    if (!down) return;
    if (code === 'KeyJ' && this.canAsk) { this.togglePlays(); return; }
    if (this.sub === 'ruck' && this.ruck?.choose) {
      // teclado: 1-3 tripleta, 4-7 línea; espacio deja las últimas elegidas
      const call = [...POD_PLAYS, ...LINE_PLAYS][Number(code.replace('Digit', '')) - 1];
      if (code.startsWith('Digit') && call) this.setChoice(call);
      else if (code === 'Space' || code === 'Enter') this.closeChoice();
      return;
    }
    if (this.sub === 'ruck' && this.ruck && (code === 'Space' || code === 'Enter')) { this.ruckTap(); return; }
    if (this.sub !== 'live') return;
    const c = this.carrier;
    if (this.maul && (code === 'Space' || code === 'Enter')) { this.maulTap(); return; }
    if (code === 'Space' && this.atBase) return; // en la base solo se sale con pase o con el joystick
    if (code === 'Space') this.dodge(this.keys.up ? -1 : this.keys.down ? 1 : c && c.y > 35 ? -1 : 1);
    if (code === 'ArrowLeft' || code === 'KeyA') { this.cancelAuto(); this.userPass(this.bestOption(-1)); }
    if (code === 'ArrowRight' || code === 'KeyD') { this.cancelAuto(); this.userPass(this.bestOption(1)); }
    if (code === 'KeyK') {
      if (!c || this.maul) return;
      if (!this.kickAim) { this.kickAim = true; this.m.timeScale = 0.5; this.aim = { x: c.x + 30, y: c.y }; }
      else if (this.aim) this.executeKick(this.aim.x, this.aim.y);
    }
  }

  /**
   * Pase que pide el usuario (flecha, tecla o tocando a un compañero). En el ROJO el delantero que la recibe de la punta
   * está para chocar contra el hueco, con la línea lejos y atrás: el primer toque no la suelta, hay que insistir.
   */
  private userPass(t: Ent | null) {
    const c = this.carrier;
    if (!t) { sfx.bad(); return; }
    if (c && c === this.crasher) {
      const now = performance.now();
      if (now - this.crashTap > 1300) {
        this.crashTap = now;
        this.m.float('¡A CHOCAR!', c.x, c.y, '#FFD54F');
        this.m.float('OTRO TOQUE Y LA SUELTA', c.x, c.y - 3, '#FFFFFF');
        sfx.bad();
        return;
      }
    }
    this.pass(t);
  }

  /** Toque en el ruck: empuja el pulso a nuestro favor (cuenta mientras el jugador está en el suelo). */
  private ruckTap() {
    const r = this.ruck!;
    r.taps++;
    r.power = Math.min(1, r.power + 0.068);
    r.boost = Math.min(0.7, r.boost + 0.08);
    r.flash = 1;
    sfx.beat();
  }

  /**
   * Pase rápido a un lado (-1 = izquierda del portador, y menor): primero el que tiene ventaja en la jugada
   * (nunca el señuelo); si el 9 sale de la base, a la punta de la tripleta; si no, el mejor colocado (no el más
   * cercano en anchura: penaliza a quien está muy atrás, como el zaguero, y a quien tiene un rival encima).
   */
  bestOption(side: -1 | 1): Ent | null {
    const c = this.carrier;
    if (!c) return null;
    const m = this.m;
    const p = this.play;
    const ok = (e: Ent | null | undefined): e is Ent => !!e && e !== c && e.canAct && e.state !== 'bound' && !this.isForward(c, e) && e.dist(c.x, c.y) <= 26;
    const des = this.designated();
    // cruz: el 12 se la devuelve al 10 que se redobla, se toque al lado que se toque y aunque aún no le haya pasado por detrás
    if (p?.active && p.call === 'cruz' && !p.looped && c.pos === 12 && des?.pos === 10 && des.canAct && des.state !== 'bound' && des.dist(c.x, c.y) <= 26) return des;
    // el que está casi detrás (el 10 en el negro) vale para los dos lados
    if (ok(des) && ((des.y - c.y) * side > 0 || Math.abs(des.y - c.y) < 1.8)) return des;
    // touch y maul: los delanteros están en la fila o agarrados; se saca para la línea o, si no hay nadie, para el 9
    // (y al salir de la melé, igual: los ocho siguen en ella)
    const line = !this.opts.pod && ((!!this.jumper && c === this.jumper) || ((this.kind === 'scrum' || this.kind === 'lineout') && (c.pos === 9 || this.atBase)));
    if (!line && (c.pos === 9 || c === this.jumper)) {
      const pod = this.pods.find((p) => ok(p.tip) && (p.tip.y - c.y) * side > 1 && p.tip.dist(c.x, c.y) < 18);
      if (pod) return pod.tip;
    }
    const decoy = p?.active && p.call === 'sombra' ? 13 : 0;
    let best: Ent | null = null, bs = 1e9;
    for (const e of m.user) {
      if (!ok(e) || e.pos === decoy || (line && e.pos < 9)) continue;
      const dy = (e.y - c.y) * side;
      if (dy < 1.5) continue;
      const depth = c.x - e.x;
      const press = m.opp.filter((d) => d.canAct && d.dist(e.x, e.y) < 3).length;
      const score = dy + Math.max(0, depth - 3) * 2.2 + press * 5 + (e.pos === 15 && depth > 6 ? 6 : 0);
      if (score < bs) { bs = score; best = e; }
    }
    if (!best && this.jumper) { const nine = m.user.find((e) => e.pos === 9); if (ok(nine)) return nine; }
    return best;
  }

  // ------------------------------------------------------------------ render
  /**
   * Flechas de por dónde va a ir cada uno en la jugada: al elegirla en el panel, mientras el balón espera en la
   * base (ruck, melé, touch o maul) y, ya en marcha, las de los que la están corriendo.
   */
  private routes(): Route[] {
    const m = this.m;
    const find = (n: number) => m.user.find((e) => e.pos === n && e.canAct) ?? null;
    const plan = (call: PlayCall, side: 1 | -1, pod: Pod | undefined, at: (e: Ent) => { x: number; y: number }) =>
      playRoutes(call, {
        side, at: (n) => { const e = find(n); return e && at(e); },
        pod: pod && { tip: at(pod.tip), inside: pod.inside && at(pod.inside), outside: pod.outside && at(pod.outside) },
      });
    const r = this.ruck;
    if (this.sub === 'ruck' && r?.choose) {
      const ch = r.choose;
      const calls = [ch.pod, ch.line].filter((c): c is PlayCall => !!c);
      return calls.flatMap((c) => plan(c, r.form.side, r.form.pods[0], (e) => r.form.targets.get(e) ?? e));
    }
    const p = this.play;
    if (this.sub !== 'live' || !p?.active || this.kickAim) return [];
    if (this.atBase) {
      // desde donde está cada uno, o desde su sitio si aún va de camino
      const at = (e: Ent) => {
        const x = this.bx + e.offX, y = clamp(this.by + e.offY, 1, 69);
        return e.dist(x, y) < 3 ? { x: e.x, y: e.y } : { x, y };
      };
      const list = plan(p.call, this.form.side, this.pods[0], at);
      // en el negro la línea arranca en cuanto el 10 recibe: también se ven los suyos
      if (p.call === 'negro' && this.thenPlay) list.push(...plan(this.thenPlay, this.form.side, undefined, at).filter((q) => q.n !== 10));
      return list;
    }
    const c = this.carrier && m.ball.holder === this.carrier ? this.carrier : m.ball.state === 'pass' ? m.ball.pass?.to : null;
    if (!c) return [];
    const des = this.designated();
    const out: Route[] = [];
    for (const e of m.user) {
      const to = e !== c && e.canAct ? this.playSpot(e, c) : null;
      if (!to || e.dist(to.x + 2.4, to.y) < 1.6) continue;
      out.push({ n: e.pos, pod: isPodPlay(p.call), role: e === des ? 'ball' : this.isDecoy(p.call, e) ? 'decoy' : 'run', pts: [{ x: e.x, y: e.y }, { x: to.x + 2.4, y: clamp(to.y, 1, 69) }] });
    }
    return out;
  }

  renderUnder(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const c = this.carrier;
    drawRoutes(ctx, m, this.routes());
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
    const ox = Math.round(j ? j.x : JOY.x), oy = Math.round(j ? j.y : JOY.y);
    ctx.save();
    ctx.globalAlpha = j ? 0.95 : 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.arc(ox, oy, JOY.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(ox + 0.5, oy + 0.5, JOY.r, 0, Math.PI * 2); ctx.stroke();
    const kx = ox + (j ? j.nx * JOY.r : 0), ky = oy + (j ? j.ny * JOY.r : 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(kx, ky, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1E7F43';
    ctx.beginPath(); ctx.arc(kx, ky, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (!j && this.hintT > 0) text(ctx, 'MOVER', JOY.x, JOY.y + JOY.r + 3, '#FFFFFF', 'center');
  }

  /**
   * Panel de jugadas: el del primer ruck ganado (sale solo y para el reloj) o el pedido con el botón de JUGADAS (el juego
   * sigue y valen para el próximo ruck). Estrecho y en una esquina de arriba; la X lo cierra.
   */
  private drawChoice(ctx: CanvasRenderingContext2D) {
    const auto = this.sub === 'ruck' && !!this.ruck?.choose;
    const sel = auto ? this.ruck!.choose! : (this.m.askedPlays ?? { pod: null, line: null });
    this.layoutPanel(ctx);
    const { x, y, w, h } = this.panel;
    ctx.fillStyle = 'rgba(5,5,5,0.72)'; // se ve a los jugadores de detrás
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFD54F';
    ctx.fillRect(x, y, w, 1);
    ctx.fillRect(x, y + h - 1, w, 1);
    text(ctx, auto ? '¡RUCK GANADO! JUGADAS' : 'PARA EL PRÓXIMO RUCK', x + 4, y + 3, '#FFD54F');
    // X: cerrar (en el del primer ruck, el balón sale ya)
    const cb0 = this.closeBtn;
    ctx.fillStyle = '#5A1F1F'; ctx.fillRect(cb0.x, cb0.y, cb0.w, cb0.h);
    ctx.fillStyle = '#FFFFFF';
    for (let i = 0; i < 7; i++) {
      ctx.fillRect(cb0.x + 4 + i, cb0.y + 2 + i, 1, 1);
      ctx.fillRect(cb0.x + 10 - i, cb0.y + 2 + i, 1, 1);
    }
    for (const cb of this.choiceBtns) {
      const on = (cb.row === 0 ? sel.pod : sel.line) === cb.call;
      cb.b.color = on ? playColor(cb.call) : '#3A3A44';
      drawButton(ctx, cb.b, on);
      if (on) { ctx.fillStyle = '#FFD54F'; ctx.fillRect(cb.b.x, cb.b.y + cb.b.h + 1, cb.b.w, 1); }
    }
    const last = sel.line ?? sel.pod;
    const msg = last ? playHelp(last)
      : auto ? `SI NO TOCAS: ${playLabel(this.m.podCall, this.gqj)} > ${playLabel(this.m.lineCall, this.gqj)}`
      : 'ELIGE TRIPLETA Y LÍNEA';
    this.wrapText(ctx, msg, x + 4, y + 13 + (CH.bh + 4) * 2, w - 8, '#BBBBBB');
    if (auto) bar(ctx, x + 4, y + h - 4, w - 8, 1, 1 - this.ruck!.choose!.t / CHOOSE_T, '#FFD54F');
  }

  /** Texto en dos líneas como mucho, partido por palabras para que quepa en el ancho dado. */
  private wrapText(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, w: number, color: string) {
    ctx.font = FONT;
    const lines: string[] = [];
    let cur = '';
    for (const word of s.split(' ')) {
      const t = cur ? cur + ' ' + word : word;
      if (ctx.measureText(t).width > w && cur) { lines.push(cur); cur = word; } else cur = t;
    }
    if (cur) lines.push(cur);
    lines.slice(0, 2).forEach((l, i) => text(ctx, i === 1 && lines.length > 2 ? l + '…' : l, x, y + i * 9, color));
  }

  /** Botón de JUGADAS, arriba a la derecha (con las pedidas debajo, en dorado). */
  private drawPlaysBtn(ctx: CanvasRenderingContext2D) {
    const b = this.playsBtn;
    b.x = VIEW_W - b.w - 4;
    const open = this.asking || (this.sub === 'ruck' && !!this.ruck?.choose);
    const ask = this.askedCalls();
    ctx.fillStyle = open ? '#3A3A44' : '#151518';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = ask || open ? '#FFD54F' : '#FFFFFF';
    ctx.fillRect(b.x, b.y, b.w, 1); ctx.fillRect(b.x, b.y + b.h - 1, b.w, 1);
    ctx.fillRect(b.x, b.y, 1, b.h); ctx.fillRect(b.x + b.w - 1, b.y, 1, b.h);
    text(ctx, 'JUGADAS', b.x + b.w / 2, b.y + 8, ask || open ? '#FFD54F' : '#FFFFFF', 'center');
    if (ask && !open) text(ctx, `${playLabel(ask.pod, this.gqj)} > ${playLabel(ask.line, this.gqj)}`, b.x + b.w, b.y + b.h + 3, '#FFD54F', 'right');
  }

  /** Empuje del maul: barra de ritmo (tocar con el cursor en lo verde), fuerza que se lleva y cómo sacarla. */
  private drawMaul(ctx: CanvasRenderingContext2D) {
    const mm = this.maul!;
    // abajo en el centro; si el maul está junto a la banda de abajo, arriba (para no taparlo)
    const w = MAUL_W + 16, x = Math.round(VIEW_W / 2 - w / 2), y = mm.y > 55 ? 24 : 204, x0 = x + 8, mid = x0 + MAUL_W / 2;
    ctx.fillStyle = 'rgba(5,5,5,0.86)'; ctx.fillRect(x, y, w, 48);
    ctx.fillStyle = '#FFD54F'; ctx.fillRect(x, y, w, 1);
    const gain = Math.floor(mm.x - mm.x0);
    text(ctx, gain > 0 ? `MAUL +${gain} M` : '¡MAUL!', x0, y + 4, '#FFD54F');
    const on = mm.flash > 0;
    text(ctx, !on ? 'EMPUJA EN LO VERDE' : mm.acc > 0.7 ? '¡PERFECTO!' : mm.acc >= 0.375 ? 'BIEN' : 'MAL', x0 + MAUL_W, y + 4, !on ? '#FFFFFF' : mm.acc >= 0.375 ? '#7CFC6A' : '#FF5252', 'right');
    ctx.fillStyle = '#222'; ctx.fillRect(x0, y + 17, MAUL_W, 9);
    ctx.fillStyle = '#2E7D32'; ctx.fillRect(Math.round(mid - mm.zone), y + 17, Math.round(mm.zone * 2), 9);
    ctx.fillStyle = '#7CFC6A'; ctx.fillRect(Math.round(mid - mm.zone * 0.35), y + 17, Math.round(mm.zone * 0.7), 9);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(Math.round(x0 + this.maulCursor(mm) * MAUL_W) - 1, y + 14, 3, 15);
    bar(ctx, x0, y + 32, MAUL_W, 3, mm.q, '#FFD54F');
    text(ctx, 'PARA SACARLA, TOCA A UN COMPAÑERO', VIEW_W / 2, y + 38, '#FFFFFF', 'center');
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    // botones pegados al borde derecho (la vista puede ensancharse)
    this.kickBtn.x = VIEW_W - KICK_X; this.passL.x = VIEW_W - 64; this.passR.x = VIEW_W - 64;
    // con el panel del primer ruck abierto, los mandos siguen ahí para jugar rápido sin elegir
    const choosing = this.sub === 'ruck' && !!this.ruck?.choose;
    if ((this.sub === 'live' && (this.holding || this.joy)) || choosing) this.drawJoystick(ctx);
    if (this.holding || choosing) {
      this.kickBtn.label = this.maul ? 'EMPUJA' : this.kickAim ? 'CANCELAR' : 'PATADA';
      this.kickBtn.color = this.kickAim ? '#555' : this.maul && Math.abs(this.maulCursor(this.maul) - 0.5) * MAUL_W < this.maul.zone ? '#43B65A' : '#1E7F43';
      drawButton(ctx, this.kickBtn);
      if (this.maul) this.drawMaul(ctx);
      if (!this.kickAim) {
        for (const [btn, side] of [[this.passL, -1], [this.passR, 1]] as const) {
          const ok = choosing || !!this.bestOption(side);
          btn.color = ok ? (side < 0 ? PASS_L : PASS_R) : '#3A3A44';
          btn.ink = ok && side > 0 ? '#1A1A1A' : undefined;
          drawButton(ctx, btn);
          // flecha pixel (arriba = izquierda del portador)
          ctx.fillStyle = ok ? btn.ink ?? '#FFFFFF' : '#888888';
          const ax = btn.x + 7, ay = btn.y + btn.h / 2;
          for (let i = 0; i < 4; i++) ctx.fillRect(ax - i, Math.round(ay + (side < 0 ? -2 + i : 2 - i)), i * 2 + 1, 1);
        }
      }
      if (this.kickAim && this.hints) text(ctx, 'TOCA EL PUNTO DE DESTINO DE LA PATADA', VIEW_W / 2 + 30, 190, '#FFD54F', 'center');
    }
    if (this.canAsk) this.drawPlaysBtn(ctx);
    if (choosing || this.asking) this.drawChoice(ctx);
    if (!choosing && this.sub === 'ruck' && this.ruck) {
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
    if (this.hints && this.atBase && this.sub === 'live' && this.carrier && !this.maul) {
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
    } else if (this.atBase && this.sub === 'live' && this.carrier && !this.maul && this.baseT > 4) {
      // lo básico: el balón espera a que se pase (o al joystick)
      if (Math.floor(this.m.t * 2.5) % 2 === 0) textOutline(ctx, 'TOCA A UN COMPAÑERO PARA SACARLA', VIEW_W / 2, 202, '#FFD54F', '#000', 'center', false);
    }
    if (this.hintT > 0 && this.sub === 'live') {
      const a = Math.min(1, this.hintT);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      const hx = Math.round(VIEW_W / 2 - 120);
      ctx.fillRect(hx, 150, 300, 44);
      text(ctx, 'ARRASTRA EN LA IZQUIERDA: MOVER AL PORTADOR', hx + 4, 153, '#FFFFFF');
      text(ctx, 'DESLIZA RÁPIDO (DCHA.): FINTA · TOCA: PASE', hx + 4, 163, '#FFFFFF');
      text(ctx, 'FLECHAS: PASE AL MEJOR COLOCADO DE ESE LADO', hx + 4, 173, '#FFFFFF');
      text(ctx, 'ICONO ROJO: ESTÁ POR DELANTE (PASE ADELANTADO)', hx + 4, 183, '#FF8A80');
      ctx.globalAlpha = 1;
    }
  }
}
