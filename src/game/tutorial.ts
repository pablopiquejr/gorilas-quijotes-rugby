import type { Appearance, Kit, Player, Team } from '../data/types';
import { POSITIONS } from '../data/positions';
import { POLLOS_TEAM } from '../data/special';
import { COLORS, FONT, HUD_H, VIEW_H, VIEW_W } from './constants';
import { POLLO_FAN, emptyLog, type Director, type Match, type Mode } from './Match';
import { crowd, sfx } from './audio';
import { text } from './render/draw';
import { OpenPlay } from './modes/OpenPlay';
import { OppDrive } from './modes/OppDrive';
import { ScrumMode } from './modes/Scrum';
import { LineoutMode } from './modes/Lineout';
import { GoalKick } from './modes/GoalKick';
import { ArrangeMode } from './modes/Arrange';
import { KickOff } from './modes/KickOff';
import { PenaltyChoice } from './modes/PenaltyChoice';

/**
 * Tutorial: los Gorilas contra un equipo de quince Pollos, con Pollo de árbitro.
 * Primero explica mecánica a mecánica (moverse, pases, patada, placaje, ruck, melé, touch y palos);
 * en cada lección pone el partido en esa situación y espera a que se haga. Luego, partido abierto.
 * El árbitro es el único que habla en todo el tutorial.
 */

export const REF_KIT: Kit = { shirt: '#1A1A1A', detail: '#39D353', shorts: '#1A1A1A', socks: '#1A1A1A' };

/** Nivel de los Pollos del tutorial: flojos, que ahí se viene a aprender. */
export const TUTORIAL_LEVEL = 3;
export const TUTORIAL_RIVAL: Team = { ...POLLOS_TEAM, aiLevel: TUTORIAL_LEVEL };

/** Aspecto de Pollo: el de la plantilla de los Gorilas (si está) o el de siempre. */
export function polloLook(roster: Player[]): Appearance {
  return (roster.find((p) => p.traits?.includes('complainer')) ?? POLLO_FAN).appearance;
}

/** Quince Pollos, uno por puesto. Delanteros de alma, aunque jueguen de ala. */
export function pollosXV(look: Appearance): Player[] {
  return POSITIONS.map((pos, i) => ({
    id: `tut-pollo-${i + 1}`, teamId: 'POL', dorsal: i + 1, name: 'Pollo', nickname: 'Pollo', position: pos,
    preferredPositions: [pos], playablePositions: [], line: i < 8 ? 'FORWARD' : 'BACK',
    attributes: { speed: 3, passing: 4, tackling: 4, stamina: 4, kicking: 3, catching: 4, scrum: 5, lineout: 4, strength: 6 },
    appearance: look, traits: [],
  }));
}

export function refereePlayer(look: Appearance): Player {
  return {
    id: 'tut-pollo-arbitro', teamId: 'REF', dorsal: 0, name: 'Pollo', nickname: 'Pollo', position: 'Árbitro',
    preferredPositions: [], playablePositions: [], line: 'FORWARD',
    attributes: { speed: 5, passing: 5, tackling: 5, stamina: 5, kicking: 5, catching: 5, scrum: 5, lineout: 5, strength: 5 },
    appearance: look, traits: [],
  };
}

// ---------------------------------------------------------------------------
// Lo que dice el árbitro

const INTRO = [
  '¡Buenas! Soy Pollo y hoy hago de árbitro, que alguien con criterio tiene que poner orden en este campo.',
  'Enfrente, el mejor equipo del mundo: quince Pollos. Delanteros todos, como Dios manda. Os voy a enseñar a jugar, mecánica a mecánica.',
  'Si os aburrís, a la derecha tenéis SIGUIENTE para saltar una lección y SALIR para iros. Pero luego no vengáis llorando.',
];

const OUTRO = [
  'Ya sabéis lo básico. Si os pitan un golpe a favor: A PALOS son tres puntos, A TOUCH ganáis metros y sacáis vosotros, y RÁPIDO se juega ya.',
  'Ahora, partido de verdad contra los Pollos. Sacáis vosotros: tocad dónde queréis que caiga el balón, a diez metros como mínimo.',
  'Yo pito y comento, que para eso soy el árbitro. Y no protestéis, que tengo tarjetas y pocas ganas de correr.',
];

/** Mientras se juega el partido abierto: Pollo pita... y opina. */
const MATCH_LINES = [
  '¡Ruck! ¡Manos fuera, que os estoy viendo!', '¡Ventaja! ... No, espera, que me he liado.', 'Yo pito mejor de lo que juego. Y juego de lujo.',
  '¡A la melé, a la melé, a la melé!', '¡Y al zaguero que le den por culo! Eso como árbitro no lo he dicho.', 'Dicen que van a poner ferrocarril hasta Yuncos...',
  'Qué bien les queda el amarillo a los Pollos, ¿eh?', '¡Ese placaje es legal! Porque lo digo yo.', 'Tarjeta amarilla... para el que se ha reído.',
  '¡Más kilos y menos fintas!', 'Como árbitro soy imparcial. Pero los Pollos son mejores.', '¡Por dentro, que ahí está la chicha!',
  '¡Esa pelota al pack, hombre! Digo... ¡siga, siga!', '¿Y el asado para cuándo? Que el árbitro también come.',
  '¡Que es adelantado! ... Ah, no, que el árbitro soy yo. Siga.', 'Los tres cuartos no se dan ni una hostia. Lo pito y lo firmo.',
  'Esto lo hacemos todo los delanteros. Hasta el arbitraje.', 'Un buen delantero no corre: llega. Un buen árbitro, tampoco.',
  '¡Fuera de juego! ... de mi campo de visión, que no veo nada.', 'Yo en mis tiempos hacía más placajes que todos vosotros juntos.',
];

const TIP = {
  kickoff: 'Saque de centro: toca dónde quieres que caiga, a 10 metros como mínimo.',
  penalty: 'Golpe a favor: A PALOS son 3 puntos, A TOUCH ganáis metros y sacáis, RÁPIDO se juega ya.',
  dropout: 'Saque de 22: toca dónde quieres que caiga el balón.',
  conversion: 'Transformación: desliza hacia arriba. Si entra, dos puntos.',
  defence: 'Atacan los Pollos: toca cuando el anillo amarillo llegue al verde.',
  lineoutDef: 'Saque suyo: elige la zona que quieres disputar y salta en lo más alto.',
  scrumDef: 'Melé suya: toca en el verde igual, a ver si se la robáis.',
  polloTry: '¡Ensayo de los Pollos! Normal: son todos como yo.',
};

type LessonId = 'move' | 'pass' | 'kick' | 'tackle' | 'ruck' | 'plays' | 'scrum' | 'lineout' | 'goal';

interface Lesson {
  id: LessonId;
  title: string;
  goal: string;
  need: number;
  intro: string[];
  ok: string;
  fail: string;
  /** Frases mientras se practica. */
  tips: string[];
  /** Los Pollos van despacio (primeras lecciones de ataque). */
  slow?: boolean;
  /** Con menú de jugadas (solo en la lección de jugadas; en las demás no sale). */
  plays?: boolean;
  /** Los Pollos van todos a placar a quien la lleva: sin placaje no hay ruck. */
  hunt?: boolean;
  /** Que te plaquen no es lo que se pide: se corta y se repite (moverse, pases y patada). */
  noTackle?: boolean;
  setup(m: Match): void;
}

const LESSONS: Lesson[] = [
  {
    id: 'move', title: 'MOVERSE', goal: 'CORRE 10 METROS CON EL BALÓN', need: 10, slow: true, noTackle: true,
    intro: [
      'Lo primero, correr con el balón. Poned el dedo en la parte izquierda y arrastrad: ahí sale el joystick, y el que lleva la pelota va hacia donde digáis.',
      'Si deslizáis el dedo rápido arriba o abajo por la parte derecha, hacéis una finta. Yo no hago fintas: yo atravieso.',
      'Tranquilos, que ahora los Pollos van despacito. Son delanteros: no corren, llegan.',
    ],
    ok: '¡Diez metros! Yo a tu edad hacía veinte... bueno, cinco, pero con tres Pollos colgados.',
    fail: '¿Ya la has perdido? Así no se puede jugar... Venga, otra vez.',
    tips: ['¡Arrastra el dedo en la izquierda, que no muerde!', '¡Hacia delante, hacia los palos de la derecha!', 'Desliza rápido arriba o abajo, a la derecha, para la finta.'],
    setup: (m) => m.userBall(30, 35, 'restart', false),
  },
  {
    id: 'pass', title: 'PASES', goal: 'HAZ 2 PASES', need: 2, slow: true, noTackle: true,
    intro: [
      'Ahora, pases. El balón SIEMPRE hacia atrás o en línea, que esto es rugby y no fútbol americano.',
      'Abajo a la derecha tenéis IZQ y DCHA: se la dan al mejor colocado de ese lado. También podéis tocar directamente al compañero.',
      'Si un compañero tiene un icono rojo encima, está por delante: si se la pasáis, adelantado y melé para ellos.',
    ],
    ok: '¡Eso son pases! Hacia atrás, como los cangrejos. Así me gusta.',
    fail: '¡Adelantado! O se os ha caído, que viene a ser lo mismo. Otra vez.',
    tips: ['IZQ y DCHA, abajo a la derecha.', '¡Hacia atrás, que te veo!', 'Toca al compañero para dársela a él.'],
    setup: (m) => m.userBall(30, 35, 'restart', false),
  },
  {
    id: 'kick', title: 'PATADA', goal: 'PATEA EL BALÓN', need: 1, slow: true, noTackle: true,
    intro: [
      'La patada. Pulsa PATADA y el juego va a cámara lenta. Luego toca dónde quieres que caiga el balón.',
      'Si te arrepientes, CANCELAR. Y hacia delante, que patear hacia atrás es de tres cuartos... bueno, patear en general es de tres cuartos.',
    ],
    ok: '¡Buena patada! Aunque a mí patear me parece de cobardes. Pero bueno.',
    fail: 'Eso no es una patada, eso es perder el balón. Otra.',
    tips: ['Botón PATADA, abajo a la derecha.', 'Toca dónde quieres que caiga.', 'Patea lejos, que los Pollos no corren.'],
    setup: (m) => m.userBall(40, 35, 'restart', false),
  },
  {
    id: 'tackle', title: 'PLACAJE', goal: 'HAZ UN PLACAJE', need: 1,
    intro: [
      'Ahora atacan los Pollos, y ya van a tope. En defensa no corres tú: placas tú.',
      'Cuando salga el anillo, toca justo cuando el círculo amarillo llegue a la zona verde. Cuanto más justo, mejor placaje. Con un PERFECTO hasta les robáis el balón.',
      'Si lo falláis, rompe la línea y los vuestros le persiguen: el primero que le alcance tiene otro anillo. Y el botón >> acelera el juego mientras ellos se lo piensan.',
    ],
    ok: '¡Placaje! Bajito y a las piernas, como os enseñé yo.',
    fail: '¡Os han pasado por encima! Normal, son Pollos. Otra vez.',
    tips: ['Toca cuando el anillo amarillo llegue al verde.', '¡Placa, placa, placa!', 'Abajo, a las piernas, que arriba es tarjeta.'],
    setup: (m) => { m.oppBall(62, 'restart'); const d = m.mode instanceof ArrangeMode ? m.mode.next : m.mode; if (d instanceof OppDrive) d.drill = true; },
  },
  {
    id: 'ruck', title: 'RUCK', goal: 'DEJA QUE TE PLAQUEN Y GANA EL RUCK', need: 1, hunt: true,
    intro: [
      'Cuando placan a uno de los vuestros hay ruck: tocad rápido, muchas veces, para empujar y ganar el balón.',
      'Corred contra los Pollos, que placar es lo único que saben hacer.',
    ],
    ok: '¡Ruck ganado! Ahí, en el barro, es donde se ganan los partidos.',
    fail: '¡Ruck perdido! Más dedo, que parecéis de mantequilla. Otra.',
    tips: ['¡Corre contra ellos, que te plaquen!', '¡Toca rápido en el ruck!', '¡Empuja, empuja!'],
    setup: (m) => m.userBall(42, 35, 'restart', false),
  },
  {
    id: 'plays', title: 'JUGADAS', goal: 'GANA EL RUCK Y ELIGE LAS DOS JUGADAS', need: 1, plays: true, hunt: true,
    intro: [
      'Ahora, jugadas. El menú solo sale cuando ganáis el primer ruck de cada ataque: el balón espera en el ruck mientras elegís, y las flechas del campo enseñan por dónde va a ir cada uno.',
      'Arriba, la tripleta, los gordos. En ROJO la punta se la da al de fuera, que entra lanzado. En NEGRO, por detrás al 10, y sale jugada. En FUENLABRADA, del 9 al 10 y del 10 a la tripleta, que carga.',
      'Abajo, la línea: HEINEKEN (a la mano), SOMBRA, REDOBLE o ZAGUERO. Al tocar una veis qué hace. Luego, con IZQ y DCHA, el balón va a quien le toca en la jugada. Si solo elegís la de los gordos, sale HEINEKEN.',
      'Si no tocáis nada, salen las últimas. En vuestra melé o touch elegís la de la línea antes de entrar. Y la touch puede ser REDUCIDA: los que sobran montan una tripleta, con su ROJO o su NEGRO.',
      'Si veis un hueco, la X cierra el menú y el balón sale ya, sin jugada. Y con el botón JUGADAS de arriba a la derecha pedís jugada cuando queráis: sale del ruck siguiente.',
    ],
    ok: '¡Jugada pedida! Si sale bien, es mía. Si sale mal, del 10.',
    fail: 'Sin ruck no hay jugada. Venga, que os plaquen y a ganarlo. Otra.',
    tips: ['¡Corre contra ellos, que te plaquen!', '¡Gana el ruck!', 'Elige arriba la de los gordos y abajo la de la línea.'],
    setup: (m) => m.userBall(42, 35, 'restart', false),
  },
  {
    id: 'scrum', title: 'MELÉ', goal: 'GANA LA MELÉ', need: 1,
    intro: [
      '¡Mi momento favorito! ¡A la melé, a la melé, a la melé!',
      'En la melé, tocad cuando el cursor blanco pase por lo verde. Tres veces.',
      'Lo verde claro del centro es perfecto. Y si fallas, los Pollos os pasan por encima, que pesamos lo nuestro.',
    ],
    ok: '¡Melé ganada! Esto lo hacemos todo los delanteros.',
    fail: '¡Melé perdida! Empujad, que parecéis de mantequilla. Otra.',
    tips: ['¡Toca en lo verde!', '¡A la melé, a la melé, a la melé!', 'Tres toques, en el verde.'],
    setup: (m) => m.scrum(50, 35, true),
  },
  {
    id: 'lineout', title: 'TOUCH', goal: 'GANA LA TOUCH', need: 1,
    intro: [
      'Touch: saque de banda. Primero elegís a qué zona se tira: DELANTE, MEDIO o ATRÁS.',
      'Después tocad cuando el saltador esté en lo más alto de la barra. Si salta Golum, ni hace falta: llega de puntillas.',
      'Si la ganáis y no la pasáis, se monta el maul con todos los delanteros: tocad EMPUJA en lo verde y avanza, hasta el ensayo si os dejan. Para sacarla, tocad a un compañero. El maul es poesía.',
    ],
    ok: '¡Touch ganada! Ese saque lo hago yo con los ojos cerrados, pero bueno.',
    fail: '¡Touch perdida! O el salto o el talonador, que la ha tirado torcida. Otra.',
    tips: ['Elige zona: DELANTE, MEDIO o ATRÁS.', '¡Toca arriba del todo!', 'Arriba, en el verde.'],
    setup: (m) => m.lineout(56, 'top', true),
  },
  {
    id: 'goal', title: 'PATADA A PALOS', goal: 'METE EL GOLPE A PALOS', need: 1,
    intro: [
      'Patada a palos. Desliza el dedo hacia arriba: la dirección es el ángulo, y lo largo y rápido que deslices, la potencia.',
      'Mirad el viento, arriba a la izquierda. Tras cada ensayo se transforma igual: dos puntos. Un golpe a palos son tres.',
    ],
    ok: '¡Dentro! Yo la metía con los ojos cerrados, pero no está mal.',
    fail: 'Esa la fallas... ¿Ves? Te lo dije. Otra.',
    tips: ['Desliza hacia arriba, hacia los palos.', 'Ojo con el viento.', 'Ni muy flojo ni muy fuerte.'],
    setup: (m) => m.goalKick(76, 27, 'penalty'),
  },
];

export const LESSON_COUNT = LESSONS.length;
const GIVE_UP = 'Bueno, ya lo pillaréis en el partido. ¡Siguiente!';
/**
 * Hacer el bobo en una lección (ensayar, irse a que te plaquen cuando no toca o dejar pasar el tiempo sin hacer lo que se
 * pide): Pollo echa la bronca y el minijuego vuelve a empezar, sin contar como intento.
 */
const BOBO = {
  try: '¡Ensayo! Muy bonito, pero deja de hacer el bobo y haz lo que toca. Desde el principio.',
  tackled: '¿Te vas a que te plaquen? Deja de hacer el bobo y haz lo que toca. Desde el principio.',
  time: '¿Esto qué es, una siesta? Deja de hacer el bobo y haz lo que toca. Desde el principio.',
};
/** Intentos por lección antes de pasar a la siguiente (los del bobo no cuentan). */
const MAX_TRIES = 3;
/** Tiempo máximo de cada intento (s): si no se ha hecho lo que se pide, bronca y otra vez desde el principio. */
const ATTEMPT_T = 35;
/** Segundos finales del intento en los que la tira de arriba avisa con la cuenta atrás. */
const ATTEMPT_WARN = 10;

/** Entre lección y lección: todos quietos mientras habla el árbitro. */
class TalkMode implements Mode {
  name = 'TUTORIAL';
  clockRunning = false;
  showField = true;
  m: Match;
  constructor(m: Match) {
    this.m = m;
    const b = m.ball;
    if (b.state !== 'held' || !b.holder) { b.state = 'dead'; b.holder = null; b.z = 0; b.vx = b.vy = b.vz = 0; b.pass = null; }
    for (const e of m.all) { if (e.state === 'cheer' || e.state === 'bound') e.state = 'run'; e.offsideHold = 0; e.runM = 0; }
  }
  update(dt: number) {
    for (const e of this.m.all) { e.steer(0, 0, dt, 6); e.integrate(dt); }
    this.m.ball.follow();
  }
  focus() { return { x: this.m.ball.x, y: this.m.ball.y, lead: 0 }; }
  hudRight() { return ''; }
}

type Stage = 'talk' | 'play' | 'praise' | 'retry' | 'match';

/** Partida de contadores para saber si se ha hecho lo que pide la lección. */
interface Counters { plays: number; passes: number; fwd: number; kicks: number; tackles: number; missed: number; rucksWon: number; rucksLost: number; scrumsWon: number; scrumsLost: number; lineoutsWon: number; lineoutsLost: number; pens: number; tries: number; tackled: number }

export interface TutorialHooks {
  /** Cambio de etapa. */
  onStage?: (stage: Stage, lesson: number) => void;
  /** Botón SALIR del campo. */
  onExit?: () => void;
}

interface TutBtn { id: 'next' | 'exit'; x: number; y: number; w: number; h: number; label: string }

export class TutorialDirector implements Director {
  m: Match;
  hooks: TutorialHooks;
  stage: Stage = 'talk';
  /** Lección actual (-1 = presentación; LESSONS.length = despedida antes del partido). */
  li = -1;
  private lines: string[] = INTRO;
  private lineI = 0;
  private chars = 0;
  private stageT = 0;
  /** Cuánto dura la etapa de felicitar o de repetir (lo que se tarda en leer la frase). */
  private holdT = 2.4;
  private tries = 0;
  /** Tiempo jugado en el intento (sin contar la colocación del principio). */
  private attemptT = 0;
  private prog = 0;
  private startX: number | null = null;
  private base: Counters | null = null;
  private speeds = new Map<object, number>();
  private tipI = 0;
  private lastLine = '';
  private shownTips = new Set<string>();
  private lastOppScore = 0;
  private lastMode: Mode | null = null;
  /** Último anillo de placaje ya contado. */
  private seenQte: object | null = null;

  constructor(m: Match, hooks: TutorialHooks = {}) {
    this.m = m;
    this.hooks = hooks;
  }

  get lesson(): Lesson | null { return LESSONS[this.li] ?? null; }
  get inMatch() { return this.stage === 'match'; }
  get hunt() { return this.stage === 'play' && !!this.lesson?.hunt; }

  /** Empieza: todos en el campo y el árbitro presentándose. */
  begin() {
    const m = this.m;
    crowd.start(m.crowdSize, m.crowdKind);
    sfx.whistle(true);
    m.hudLabel = 'TUTORIAL';
    m.ball.holder = null; m.ball.state = 'dead'; m.ball.x = 50; m.ball.y = 35; m.ball.z = 0;
    this.talk(INTRO, -1);
    m.snapCamera();
  }

  // ------------------------------------------------------------------ etapas
  private talk(lines: string[], li: number) {
    const m = this.m;
    this.li = li;
    this.lines = lines;
    this.lineI = 0;
    this.chars = 0;
    this.stage = 'talk';
    this.stageT = 0;
    this.neutralize();
    m.mode = new TalkMode(m);
    m.bubbles = [];
    this.hooks.onStage?.('talk', li);
  }

  /** Corta lo que tuviera pendiente el partido (banners con salida, cámara lenta de la patada...). */
  private neutralize() {
    const m = this.m;
    for (const b of m.banners) b.cb = undefined;
    m.banners = m.banners.filter((b) => b.t < b.dur - 0.25);
    m.timeScale = 1;
  }

  private counters(): Counters {
    const m = this.m;
    return {
      passes: m.log.passes, fwd: m.log.forwardPasses, kicks: m.log.kicks, tackles: m.stats.tacklesMade, missed: m.log.tacklesMissed,
      plays: m.playsChosen, rucksWon: m.log.rucksWon, rucksLost: m.log.rucksLost, scrumsWon: m.stats.scrumsWon, scrumsLost: m.stats.scrumsLost,
      lineoutsWon: m.stats.lineoutsWon, lineoutsLost: m.stats.lineoutsLost, pens: m.stats.penalties[0], tries: m.stats.tries[0],
      tackled: m.log.tackled,
    };
  }

  /** Pone el partido en la situación de la lección. */
  private play() {
    const L = this.lesson!;
    const m = this.m;
    this.setSlow(!!L.slow);
    m.noPlays = !L.plays;
    this.neutralize();
    m.bubbles = [];
    this.prog = 0;
    this.attemptT = 0;
    this.startX = null;
    m.score = [0, 0]; // en las lecciones el marcador no cuenta
    this.base = this.counters();
    this.seenQte = null;
    for (const e of m.all) e.runM = 0;
    this.stage = 'play';
    this.stageT = 0;
    m.firstPossession = L.id === 'move';
    L.setup(m);
    this.hooks.onStage?.('play', this.li);
  }

  private next() {
    if (this.li + 1 < LESSONS.length) {
      this.tries = 0;
      this.talk(LESSONS[this.li + 1].intro, this.li + 1);
    } else {
      this.setSlow(false);
      this.talk(OUTRO, LESSONS.length);
    }
  }

  /** Botón «Siguiente lección». */
  skipLesson() {
    if (this.stage === 'match') return;
    if (this.li < 0 || this.li >= LESSONS.length) { this.finishTalk(); return; }
    this.next();
  }

  private finishTalk() {
    if (this.li < 0) { this.tries = 0; this.talk(LESSONS[0].intro, 0); return; }
    if (this.li >= LESSONS.length) { this.startMatch(); return; }
    this.play();
  }

  /** Partido abierto: marcador a cero y saque de centro de los Gorilas. */
  private startMatch() {
    const m = this.m;
    this.setSlow(false);
    this.neutralize();
    m.banners = [];
    m.bubbles = [];
    m.score = [0, 0];
    m.clock = 0;
    m.half = 1;
    m.phase = 1;
    m.finished = false;
    Object.assign(m.stats, {
      tries: [0, 0], conversions: [0, 0], penalties: [0, 0], dropGoals: [0, 0], metres: 0, phases: 0, tacklesMade: 0,
      turnoversWon: 0, turnoversLost: 0, scrumsWon: 0, scrumsLost: 0, lineoutsWon: 0, lineoutsLost: 0, carries: {},
    });
    m.log = emptyLog();
    m.hudLabel = null;
    m.firstPossession = true;
    this.stage = 'match';
    m.noPlays = false;
    this.lastOppScore = 0;
    this.shownTips.clear();
    this.hooks.onStage?.('match', this.li);
    m.start(1);
    m.bubbleT = 4;
  }

  /** Pollos lentos en las primeras lecciones (velocidad original guardada para devolverla). */
  private setSlow(on: boolean) {
    for (const e of this.m.opp) {
      if (on) {
        if (!this.speeds.has(e)) this.speeds.set(e, e.maxSpeed);
        e.maxSpeed = 2.2;
      } else if (this.speeds.has(e)) {
        e.maxSpeed = this.speeds.get(e)!;
        this.speeds.delete(e);
      }
    }
  }

  // ------------------------------------------------------------------ cada fotograma
  update(dt: number) {
    const m = this.m;
    this.stageT += dt;
    if (this.stage !== 'match') {
      m.clock = 0; // en las lecciones no corre el reloj (ni llega el descanso)
      m.hudLabel = 'TUTORIAL';
    }
    if (this.stage === 'talk') {
      this.chars += dt * 55;
      return;
    }
    if (this.stage === 'praise') {
      if (this.stageT > this.holdT) this.next();
      return;
    }
    if (this.stage === 'retry') {
      if (this.stageT > this.holdT) {
        if (this.tries >= MAX_TRIES) this.next();
        else this.play();
      }
      return;
    }
    if (this.stage === 'play') {
      if (!(m.mode instanceof ArrangeMode)) this.attemptT += dt;
      this.check();
      return;
    }
    if (this.stage === 'match') this.matchTips();
  }

  /** ¿Se ha hecho lo que pide la lección? ¿Se ha perdido la jugada? */
  private check() {
    const L = this.lesson!;
    const m = this.m;
    const b0 = this.base!;
    const c = this.counters();
    const mode = m.mode;
    const next = mode instanceof ArrangeMode ? mode.next : mode;
    let done = false, failed = false;
    const attack = next instanceof OpenPlay;
    switch (L.id) {
      case 'move': {
        const h = m.ball.state === 'held' ? m.ball.holder : null;
        if (mode instanceof OpenPlay && mode.sub === 'live' && h && h.team === 0) {
          if (this.startX === null) this.startX = h.x;
          this.prog = Math.max(this.prog, Math.floor(h.x - this.startX));
        }
        done = this.prog >= L.need;
        failed = !attack;
        break;
      }
      case 'pass':
        this.prog = c.passes - b0.passes;
        // pase adelantado bloqueado (regla por defecto): solo la bronca, la jugada sigue
        if (c.fwd > b0.fwd) { this.base = { ...b0, fwd: c.fwd }; m.say('¡Eso es adelantado! Hacia atrás, que te veo.'); }
        done = this.prog >= L.need && m.ball.state === 'held' && m.ball.holder?.team === 0;
        failed = !attack;
        break;
      case 'kick':
        this.prog = c.kicks - b0.kicks;
        done = this.prog >= L.need;
        failed = !attack;
        break;
      case 'tackle': {
        // solo cuenta el placaje del anillo (el que hace el jugador)
        const q = next instanceof OppDrive ? next.qte : null;
        if (q && q.done && q !== this.seenQte) {
          this.seenQte = q;
          if (q.result === 'miss') m.say('¡Fallado! Hasta mi abuela placa mejor. Espera al verde.');
          else this.prog++;
        }
        done = this.prog >= L.need;
        failed = !done && !(next instanceof OppDrive);
        break;
      }
      case 'ruck':
        this.prog = c.rucksWon - b0.rucksWon;
        done = this.prog >= L.need;
        failed = c.rucksLost > b0.rucksLost || !attack;
        break;
      case 'plays':
        this.prog = c.plays - b0.plays;
        done = this.prog >= L.need;
        failed = !done && (c.rucksLost > b0.rucksLost || !attack);
        break;
      case 'scrum':
        this.prog = c.scrumsWon - b0.scrumsWon;
        done = this.prog >= L.need;
        failed = c.scrumsLost > b0.scrumsLost || !(next instanceof ScrumMode || next instanceof OpenPlay);
        break;
      case 'lineout':
        this.prog = c.lineoutsWon - b0.lineoutsWon;
        done = this.prog >= L.need;
        failed = c.lineoutsLost > b0.lineoutsLost || !(next instanceof LineoutMode || next instanceof OpenPlay);
        break;
      case 'goal':
        this.prog = c.pens - b0.pens;
        done = this.prog >= L.need;
        failed = !(mode instanceof GoalKick) || (mode.state === 'result' && !mode.success);
        break;
    }
    if (done) {
      sfx.good();
      this.hold('praise', L.ok);
      return;
    }
    // haciendo el bobo (en todas menos en la de palos, que ya es patear): bronca y desde el principio, sin gastar intento
    if (L.id !== 'goal') {
      const bobo = c.tries > b0.tries ? BOBO.try : L.noTackle && c.tackled > b0.tackled ? BOBO.tackled : this.attemptT > ATTEMPT_T ? BOBO.time : null;
      if (bobo) { sfx.bad(); this.hold('retry', bobo); return; }
    }
    if (failed) {
      this.tries++;
      this.hold('retry', this.tries < MAX_TRIES ? L.fail : GIVE_UP);
    }
  }

  /**
   * Felicita o pide repetir: el árbitro lo dice y se espera lo que se tarda en leerlo. La jugada se corta en seco (todos
   * quietos y sin transformación, golpe ni saque pendientes), para que no se pueda seguir jugando mientras habla. En la
   * de palos no: ahí se ve entrar (o no) el balón.
   */
  private hold(stage: 'praise' | 'retry', line: string) {
    const m = this.m;
    if (this.lesson?.id !== 'goal') {
      this.neutralize();
      m.banners = [];
      m.mode = new TalkMode(m);
      if (stage === 'retry') m.score = [0, 0]; // (un ensayo del bobo no sube al marcador)
    }
    this.stage = stage;
    this.stageT = 0;
    this.holdT = Math.max(2.2, Math.min(4.6, line.length * 0.05));
    m.say(line);
    this.hooks.onStage?.(stage, this.li);
  }

  /** En el partido abierto: una explicación rápida la primera vez que sale cada cosa. */
  private matchTips() {
    const m = this.m;
    const mode = m.mode;
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      if (mode instanceof KickOff && mode.team === 0) this.tip(mode.kind === 'dropout' ? 'dropout' : 'kickoff');
      else if (mode instanceof PenaltyChoice) this.tip('penalty');
      else if (mode instanceof GoalKick && mode.type === 'conversion') this.tip('conversion');
      else if (mode instanceof OppDrive) this.tip('defence');
      else if (mode instanceof LineoutMode && !mode.userThrow) this.tip('lineoutDef');
      else if (mode instanceof ScrumMode && !mode.userFeed) this.tip('scrumDef');
    }
    if (m.score[1] >= this.lastOppScore + 5) { this.lastOppScore = m.score[1]; m.say(TIP.polloTry); }
    else if (m.score[1] > this.lastOppScore) this.lastOppScore = m.score[1];
  }

  private tip(k: keyof typeof TIP) {
    if (this.shownTips.has(k)) return;
    this.shownTips.add(k);
    this.m.say(TIP[k]);
  }

  /** Lo que dice el árbitro cuando le toca hablar. */
  line(): string {
    if (this.stage === 'talk') return '';
    const L = this.lesson;
    if (this.stage === 'play' && L) return L.tips[this.tipI++ % L.tips.length];
    if (this.stage !== 'match') return '';
    let s = MATCH_LINES[Math.floor(this.m.rng.next() * MATCH_LINES.length)];
    if (s === this.lastLine) s = MATCH_LINES[(MATCH_LINES.indexOf(s) + 1) % MATCH_LINES.length];
    this.lastLine = s;
    return s;
  }

  // ------------------------------------------------------------------ toques
  pointerDown(x: number, y: number): boolean {
    for (const b of this.buttons()) {
      if (x < b.x - 3 || x > b.x + b.w + 3 || y < b.y - 4 || y > b.y + b.h + 4) continue;
      sfx.click();
      if (b.id === 'exit') this.hooks.onExit?.();
      else this.skipLesson();
      return true;
    }
    if (this.stage !== 'talk') return false;
    this.advance();
    return true;
  }

  /**
   * Botones dentro del campo (por debajo del marcador, donde no los tapa la barra del móvil):
   * SIGUIENTE salta la lección (o la presentación) y SALIR deja el tutorial.
   */
  private buttons(): TutBtn[] {
    const m = this.m;
    const y = this.stage === 'talk' ? HUD_H + 74 : m.mode instanceof GoalKick ? VIEW_H - 32 : this.stage === 'match' ? HUD_H + 4 : HUD_H + 15;
    const out: TutBtn[] = [];
    let x = VIEW_W - 4;
    const add = (id: TutBtn['id'], label: string) => { const w = Math.round(label.length * 5.4 + 10); x -= w; out.push({ id, x, y, w, h: 13, label }); x -= 5; };
    add('exit', 'SALIR');
    if (this.stage !== 'match' && this.li < LESSONS.length) add('next', this.li < 0 ? 'SALTAR INTRO >>' : 'SIGUIENTE >>');
    return out;
  }

  key(code: string, down: boolean): boolean {
    if (this.stage !== 'talk') return false;
    if (down && (code === 'Space' || code === 'Enter' || code === 'ArrowRight')) this.advance();
    return true;
  }

  private advance() {
    const cur = this.lines[this.lineI] ?? '';
    if (this.chars < cur.length) { this.chars = cur.length; return; }
    sfx.click();
    if (this.lineI + 1 < this.lines.length) { this.lineI++; this.chars = 0; return; }
    this.finishTalk();
  }

  // ------------------------------------------------------------------ dibujo
  render(ctx: CanvasRenderingContext2D) {
    if (this.stage === 'talk') this.renderTalk(ctx);
    else if (this.stage !== 'match' && this.lesson) this.renderStrip(ctx);
    for (const b of this.buttons()) {
      ctx.fillStyle = 'rgba(5,5,5,0.82)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = b.id === 'exit' ? '#FF7043' : '#FFD54F';
      ctx.fillRect(b.x, b.y + b.h - 1, b.w, 1);
      text(ctx, b.label, b.x + b.w / 2, b.y + 3, '#FFFFFF', 'center');
    }
  }

  /** Panel del árbitro: retrato, nombre y el texto saliendo letra a letra. */
  private renderTalk(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const x0 = 38, y0 = HUD_H + 4, w = VIEW_W - x0 - 4, h = 66;
    ctx.fillStyle = 'rgba(5,5,5,0.92)';
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = COLORS.pink;
    ctx.fillRect(x0, y0, w, 2);
    ctx.fillRect(x0, y0 + h - 1, w, 1);
    const ref = m.referee;
    if (ref) {
      const img = ref.sprite.right[0];
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, x0 + 8, y0 + 10, img.width * 2, img.height * 2);
    }
    text(ctx, 'POLLO · ÁRBITRO', x0 + 46, y0 + 6, '#FFD54F');
    const tag = this.li < 0 ? 'TUTORIAL' : this.li >= LESSONS.length ? 'PARTIDO ABIERTO' : `LECCIÓN ${this.li + 1}/${LESSONS.length} · ${LESSONS[this.li].title}`;
    text(ctx, tag, x0 + w - 6, y0 + 6, '#7CFC6A', 'right');
    const cur = this.lines[this.lineI] ?? '';
    const shown = cur.slice(0, Math.floor(this.chars));
    ctx.font = FONT;
    wrap(ctx, shown, w - 56).slice(0, 4).forEach((l, i) => text(ctx, l, x0 + 46, y0 + 19 + i * 10, '#FFFFFF'));
    const ready = this.chars >= cur.length;
    if (ready && Math.floor(m.t * 2.5) % 2 === 0) text(ctx, this.lineI + 1 < this.lines.length ? 'TOCA PARA SEGUIR >>' : this.li >= LESSONS.length ? '¡A JUGAR! >>' : 'TOCA PARA PROBARLO >>', x0 + w - 6, y0 + h - 11, '#FFD54F', 'right');
    text(ctx, `${this.lineI + 1}/${this.lines.length}`, x0 + 46, y0 + h - 11, '#777777');
  }

  /** Tira de arriba durante la práctica: qué hay que hacer y cuánto falta. */
  private renderStrip(ctx: CanvasRenderingContext2D) {
    const L = this.lesson!;
    const m = this.m;
    const prog = Math.max(0, Math.min(L.need, this.prog));
    const count = L.id === 'move' ? ` (${prog}/${L.need} M)` : L.need > 1 ? ` (${prog}/${L.need})` : '';
    // el límite del intento se ve venir: en los últimos segundos, cuenta atrás (si no, la bronca pillaba por sorpresa)
    const left = ATTEMPT_T - this.attemptT;
    const hurry = this.stage === 'play' && L.id !== 'goal' && left <= ATTEMPT_WARN;
    const label = `${this.li + 1}/${LESSONS.length} · ${L.title}: ${L.goal}${count}${hurry ? ` · ¡${Math.max(0, Math.ceil(left))} S!` : ''}`;
    ctx.font = FONT;
    const w = Math.ceil(ctx.measureText(label).width) + 14;
    const atBottom = m.mode instanceof GoalKick;
    const x = Math.round(VIEW_W / 2 + 14 - w / 2), y = atBottom ? VIEW_H - 15 : HUD_H + 1;
    ctx.fillStyle = 'rgba(5,5,5,0.85)';
    ctx.fillRect(x, y, w, 11);
    ctx.fillStyle = this.stage === 'praise' ? '#7CFC6A' : this.stage === 'retry' || hurry ? '#FF7043' : '#FFD54F';
    // la raya de abajo es el tiempo que queda del intento (entera fuera de la práctica y en la de palos, que no tiene límite)
    const frac = this.stage === 'play' && L.id !== 'goal' ? Math.max(0, Math.min(1, left / ATTEMPT_T)) : 1;
    ctx.fillRect(x, atBottom ? y : y + 10, Math.round(w * frac), 1);
    text(ctx, label, x + 7, y + 2, this.stage === 'praise' ? '#7CFC6A' : hurry && Math.floor(m.t * 2.5) % 2 === 0 ? '#FF7043' : '#FFFFFF');
  }
}

/** Parte un texto en líneas que caben en `maxW` píxeles. */
function wrap(ctx: CanvasRenderingContext2D, s: string, maxW: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of s.split(' ')) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
