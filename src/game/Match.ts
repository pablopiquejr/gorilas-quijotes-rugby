import { kitOf, type Kit, type MatchStats, type Player, type Settings, type Team } from '../data/types';
import { matchOppKit } from '../data/kits';
import { displayName, shortName } from '../data/positions';
import { isHouse } from '../data/special';
import { COLORS, FIELD_W, FONT, HUD_H, PLAY_H, PX_Z, VIEW_H, VIEW_W, WORLD_H, WORLD_W, wx, wy, toMeters } from './constants';
import { Ball, Ent, type SetKind } from './entities';
import { Rng, clamp, lerp } from './rng';
import { crowd, sfx, type CrowdKind } from './audio';
import { buildStadium, ceferinoFans, drawBarHut, drawBBQ, drawFan, drawPosts, type Fan, drawScoreboard, drawSmoke, updateSmoke, type Smoke, type StadiumTheme } from './render/field';
import { bubble, ellipse, rugbyBall, text, textOutline } from './render/draw';
import { makeSprite, spriteKey } from './render/sprites';
import { WEATHER_FX, WeatherLayer, drawWeatherIcon, type WeatherFx, type WeatherKind } from './weather';
import { OpenPlay } from './modes/OpenPlay';
import { ArrangeMode } from './modes/Arrange';
import { OppDrive } from './modes/OppDrive';
import { ScrumMode } from './modes/Scrum';
import { LineoutMode } from './modes/Lineout';
import { GoalKick } from './modes/GoalKick';
import { PenaltyChoice } from './modes/PenaltyChoice';
import { KickOff } from './modes/KickOff';
import { Recorder, ReplayMode, type Moment } from './replay';
import type { PlayCall } from './plays';

export interface Mode {
  name: string;
  clockRunning: boolean;
  showField: boolean;
  update(dt: number): void;
  focus?(): { x: number; y: number; lead: number };
  /** Plano corto del campo: aumento y punto de la pantalla en el centro. */
  zoom?(): { k: number; x: number; y: number } | null;
  /** Cámara alejada (menos de 1): se ve más campo. El saque de centro enseña el campo a todo lo ancho. */
  viewK?(): number;
  renderUnder?(ctx: CanvasRenderingContext2D): void;
  renderOver?(ctx: CanvasRenderingContext2D): void;
  renderOverlay?(ctx: CanvasRenderingContext2D): void;
  /** Hay un menú en pantalla: los bocadillos se dibujan encima para que se lean. */
  menuOpen?(): boolean;
  /** Se está disputando un ruck (en la repetición se pasa más deprisa). */
  inRuck?(): boolean;
  renderScene?(ctx: CanvasRenderingContext2D): void;
  /** id: dedo (multitáctil). Los modos sin multiTouch solo reciben el movimiento del primer dedo. */
  pointerDown?(x: number, y: number, id?: number): void;
  pointerMove?(x: number, y: number, id?: number): void;
  pointerUp?(x: number, y: number, id?: number): void;
  multiTouch?: boolean;
  key?(code: string, down: boolean): void;
  hudRight?(): string;
  /** Vuelve a colocar a los jugadores según lo elegido (tipo de touch, jugada) mientras se forma la fase estática. */
  lineUp?(): void;
}

export interface MatchConfig {
  userTeam: Team;
  oppTeam: Team;
  userXV: Player[]; // ordenado por posición 1..15
  userBench: Player[];
  oppXV: Player[];
  oppBench: Player[];
  userKit: Kit;
  oppKit: Kit;
  /** Equipaciones elegidas a mano antes del partido: se respetan aunque se parezcan (ya se avisó). */
  kitsChosen?: boolean;
  userIsHome: boolean;
  kickerId: string | null;
  /** Nivel del rival, de 1 a 10. */
  oppLevel: number;
  /** Superioridad de un rival de otra categoría (partido rápido): se suma a su nivel. */
  gap?: number;
  settings: Settings;
  seed: number;
  venue: string;
  allUserRoster: Player[];
  /** Tiempo del día del partido. */
  weather?: WeatherKind;
  /** Árbitro en el campo (tutorial): es el único que habla en todo el partido. */
  referee?: { player: Player; kit: Kit };
}

export type MatchEvent =
  | { type: 'halftime' }
  | { type: 'fulltime' }
  | { type: 'pause' };

/** Guion que manda sobre el partido (tutorial): se actualiza y se dibuja encima, y puede quedarse con los toques. */
export interface Director {
  update(dtReal: number): void;
  render(ctx: CanvasRenderingContext2D): void;
  /** true si se queda con el toque (p. ej. para pasar el texto del árbitro). */
  pointerDown(x: number, y: number): boolean;
  key(code: string, down: boolean): boolean;
  /** Frase del árbitro cuando le toca hablar ('' = ahora se calla). */
  line(): string;
  /** En esta lección los rivales van todos a placar a quien la lleva (hace falta que le placen). */
  readonly hunt: boolean;
}

/**
 * Opciones para dar el balón al usuario sin pausa (juego continuo).
 * play: jugada con la que sale esta fase; then: jugada de la línea que va detrás (tripleta y luego línea);
 * rucks: rucks ganados ya en esta posesión (en el primero se eligen las dos jugadas);
 * pod: tripleta ya montada, [punta, interior, fuera] (los que sobran en la touch reducida);
 * prog: hasta dónde ha llegado el balón en la posesión y el rato de juego que lleva sin ganar metros.
 */
export interface UserBallOpts { continuous?: boolean; carrier?: Ent; play?: PlayCall; then?: PlayCall; rucks?: number; pod?: Ent[]; prog?: { x: number; t: number } }
export interface OppBallOpts { continuous?: boolean; y?: number; carrier?: Ent }

/** Botón de pausa: grande y algo más abajo que el marcador (lejos del borde y de las notificaciones). */
export const PAUSE_BTN = { x: 4, y: HUD_H + 5, w: 28, h: 24 };

interface Banner { text: string; sub?: string; t: number; dur: number; color: string; cb?: () => void }
interface Floater { text: string; x: number; y: number; t: number; color: string }
interface Confetti { x: number; y: number; vx: number; vy: number; c: string; life: number }
interface Bubble { text: string; t: number; who: Ent | 'bench' | 'coach' | 'fan'; name?: string }

/** Míster del club: Emma, argentino, pelo negro y sin barba. De pie junto a nuestro banquillo. */
const COACH_X = 34.2, COACH_Y = FIELD_W + 2.6;
export const COACH_LOOK = { height: 'medium', build: 'slim', skinTone: 'light', hair: { style: 'short', color: 'black' }, facialHair: { style: 'none', color: 'black' }, eyes: 'dark' } as const;
export const COACH_KIT: Kit = { shirt: '#1A1A1A', detail: '#FF4FA3', shorts: '#2B2B33', socks: '#1A1A1A' };

/** Registro de lo que hace el usuario en el partido (para la charla de Emma en el descanso). */
export interface PlayLog {
  passes: number; passDrops: number; forwardPasses: number; intercepts: number; handling: number;
  kicks: number; kickMetres: number;
  carries: number; tackled: number; tackledOwnHalf: number; brokenTackles: number; dodges: number; bigGains: number;
  rucksWon: number; rucksLost: number; penaltiesConceded: number;
  tacklesMissed: number; attackT: number; defenceT: number;
  /** por jugador (nombre corto): balones caídos y placajes fallados */
  dropsBy: Record<string, number>; missedBy: Record<string, number>;
}
export const emptyLog = (): PlayLog => ({
  passes: 0, passDrops: 0, forwardPasses: 0, intercepts: 0, handling: 0, kicks: 0, kickMetres: 0,
  carries: 0, tackled: 0, tackledOwnHalf: 0, brokenTackles: 0, dodges: 0, bigGains: 0,
  rucksWon: 0, rucksLost: 0, penaltiesConceded: 0, tacklesMissed: 0, attackT: 0, defenceT: 0,
  dropsBy: {}, missedBy: {},
});

/** Pollo: delantero de toda la vida (gordo, pesado y orgulloso). Odia a los tres cuartos: "no hacen nada y no se dan hostias". */
const POLLO_LINES = [
  'Dicen que van a poner ferrocarril hasta Yuncos...', '¡A la melé, a la melé, a la melé!', '¡Y al zaguero que le den por culo!',
  'Esto lo hacemos todo los delanteros...', '¡Los tres cuartos no se dan ni una hostia!', 'Mucho pelo y mucha carrera, pero al ruck no va ni uno',
  '¿Para qué abrís? ¡Por dentro, que ahí está la chicha!', 'Un buen delantero no corre: llega', '¡Más kilos y menos fintas!',
  'Los tres cuartos solo salen en la foto', '¡Melé, que es lo que sabemos hacer!', 'Yo en mis tiempos hacía más placajes',
  '¡Apoyad el ruck, que no me levanto solo!', '¿Otra vez a correr? Yo no he venido a esto', '¡Esa pelota al pack, hombre!',
  '¿Y el asado para cuándo?', 'Con este peso no se corre, se empuja', '¡Que es adelantado, árbitro!', '¡Más que hacemos todo!',
  'Ni un balón me pasan...', 'El ala ese no se ha manchado la camiseta en su vida', 'Así no se puede jugar...',
];

/** Pullas de Pollo a compañeros concretos (solo si están en el campo). Clave: mote o nombre de pila. */
const POLLO_JABS: Record<string, string[]> = {
  Strudel: ['¡Stru, que estás en fuera de juego!', '¡Árbitro, el Stru está en fuera de juego toda la tarde!', 'Stru, ¿tú sabes dónde está la línea de fuera de juego?'],
  Gas: ['¡Gas, que ya no tienes edad para esto!', 'Gas jugaba ya cuando el balón era redondo', '¡Gas, que te veo con el andador!'],
  Pechopa: ['Pechopa, ese mullet no asusta a nadie', '¡Pechopa, que te pisas el pelo!'],
  Raz: ['¡Raz, gabacho, que esto no es el Top 14!', 'Raz, ¿eso es rugby o es un desfile en París?'],
  Hugo: ['¡Hugo, agáchate que tapas el sol!', 'Hugo y Golum: para el touch no hace falta escalera'],
  Golum: ['¡Golum, que desde ahí arriba no ves el balón!', 'Golum, ¿qué tiempo hace ahí arriba?'],
  Gabi: ['¡Gabi, que no te veo entre tanto delantero!', 'Gabi, ponte de puntillas que no llegas al ruck', '¿Dónde está Gabi? Ah, ahí abajo',
    'Gabi, peruano enano: por debajo de los placajes pasas sin agacharte', '¡Aúpa Gabi! Peruano, enano y medio melé: lo tiene todo'],
  Magestad: ['¡Mages, el gitano más rápido del equipo! Bueno, y el único', '¡Olé, Mages! Con ese arte de gitano bailas a cualquiera'],
  Marco: ['Marco se quita la camiseta y lleva un jersey debajo... ¡ah no, que es su pelo!', '¡Marco, con ese pelo no te hace falta térmica!'],
};
/** En los equipos especiales, además, estas. */
const POLLO_TEAM_LINES: Record<string, string[]> = {
  ALL: ['¡Un diez en todo! Ya era hora de que alguien lo reconociera', '¿Diez en velocidad? Pues pienso seguir llegando el último', 'Hoy hasta los tres cuartos placan. Esto es ciencia ficción',
    'Camiseta de oro... y el asado lo sigue pagando el mismo'],
  POL: ['¡Quince Pollos! Por fin un equipo como Dios manda', '¿Quién ha puesto a Pollo de ala? ¡Si no llego ni al ruck!', '¡Pásamela, Pollo! No, tú no, el otro Pollo',
    '¡Pollo, eso lo hago yo mejor que tú!', 'Aquí no hay tres cuartos: hay delanteros mal colocados', 'Somos quince y nos quejamos por treinta'],
};
const isPollo = (p: Player) => !!p.traits?.includes('complainer');
const POLLO_KICK = ['Esa la fallas...', 'Uy, esa no entra ni de broma', 'Yo la metía con los ojos cerrados', 'Venga, a fallarla como siempre'];

/**
 * Pollo en la banda, de aficionado, cuando no juegas con los Gorilas (selecciones y demás clubes):
 * a los profesionales también les dice que él lo haría mejor.
 */
export const POLLO_FAN: Player = {
  id: 'pollo-fan', teamId: 'GQJ', dorsal: 2, name: 'Pollo', nickname: 'Pollo', position: 'Talonador',
  preferredPositions: ['Talonador'], playablePositions: [], line: 'FORWARD',
  attributes: { speed: 3, scrum: 8, lineout: 8, strength: 8, passing: 7, tackling: 8, stamina: 8, kicking: 5, catching: 8 },
  appearance: { height: 'short', build: 'heavy', skinTone: 'light', hair: { style: 'bald', color: 'none' }, facialHair: { style: 'goatee', color: 'gray' }, eyes: 'dark' },
  traits: ['complainer'],
};
export const FAN_KIT: Kit = { shirt: '#FF4FA3', detail: '#FFFFFF', shorts: '#2B3A55', socks: '#2B2B33' };
const FAN_X = 22, FAN_Y = FIELD_W + 3.2;
const POLLO_FAN_LINES = [
  '¡Eso lo hago yo mejor, y con tres cervezas encima!', '¡Tanto profesional y ninguno empuja como en Yuncos!',
  '¡Que me saquen a mí, que yo sí que placo!', '¡Si me dejan jugar a mí, ganamos de cuarenta!',
  '¡Profesionales, dicen! ¡Yo entreno con una pata de jamón!', '¡Yo he jugado en el Ceferino Toribio, chavales, eso sí es rugby!',
  '¡Tanto gimnasio para esto!', '¡A la melé, a la melé, a la melé!', '¡Y al zaguero que le den por culo!',
  '¡Por dentro, que ahí está la chicha!', '¡Esa pelota al pack, hombre!', 'Dicen que van a poner ferrocarril hasta Yuncos...',
  '¡Con lo que cobráis y no sabéis ni hacer un ruck!', '¡En los Gorilas esto lo arreglamos en dos fases!',
];
/** Pullas a un jugador del campo ({n} = su nombre). A los tres cuartos, con más ganas. */
const POLLO_FAN_JABS = [
  '¡{n}, eso lo hago yo mejor y peso el doble!', '¡{n}, en los Gorilas no pasabas del banquillo!',
  '¡{n}, te cambio el sueldo por mi bocadillo de panceta!', '¡{n}, te he visto en la tele y en Yuncos no juegas ni de aguador!',
  '¡{n}, ese placaje lo hace mi abuela!', '¡Venga, {n}, que eso en el Ceferino lo hace hasta Kiko!',
];
const POLLO_FAN_BACK_JABS = [
  '¡{n}, tanto correr y no te has manchado la camiseta!', '¡{n}, eres tres cuartos: o sea, que no te das ni una hostia!',
  '¡{n}, menos peinado y más ruck!',
];
const POLLO_FAN_KICK = ['¡Esa la meto yo con la zurda!', 'Uy, profesional... ¡esa no entra!', '¡Para patear así salgo yo!', '¡Yo la metía con los ojos cerrados!'];

/** Velocidad de la simulación respecto al tiempo real (más bajo = más tranquilo). */
export const GAME_SPEED = 0.72;

/** Gente del tercer tiempo: asadores, bebiendo y en la barra del bar (solo en el lado del asado). */
const BBQ_FANS: Fan[] = [
  { x: 115.2, y: 30.6, skin: '#F1C9A5', shirt: '#FF4FA3', hair: '#5A3A1E', pose: 'grill', face: 1, ph: 0 },
  { x: 118.9, y: 30.4, skin: '#C68C63', shirt: '#FFFFFF', hair: '#1A1A1A', pose: 'grill', face: -1, ph: 1.6 },
  { x: 113.6, y: 33.4, skin: '#EDBE9C', shirt: '#1E7F43', hair: '#C9A15A', pose: 'drink', face: 1, ph: 0.7 },
  { x: 116.2, y: 34.6, skin: '#8D5A3B', shirt: '#D9F99D', hair: '#1A1A1A', pose: 'talk', face: -1, ph: 2.2 },
  { x: 120.6, y: 33.8, skin: '#F1C9A5', shirt: '#3B5BA5', hair: '#7A7A7A', pose: 'drink', face: -1, ph: 3.1 },
  { x: 113.8, y: 27.4, skin: '#EDBE9C', shirt: '#FF4FA3', hair: '#2A1A10', pose: 'talk', face: 1, ph: 4.0 },
  { x: 119.8, y: 17.2, skin: '#C68C63', shirt: '#FFFFFF', hair: '#5A3A1E', pose: 'drink', face: 1, ph: 1.1 },
  { x: 123.4, y: 17.6, skin: '#EDBE9C', shirt: '#1E7F43', hair: '#C9A15A', pose: 'talk', face: -1, ph: 2.7 },
  { x: 125.6, y: 19.8, skin: '#F1C9A5', shirt: '#FF4FA3', hair: '#1A1A1A', pose: 'drink', face: -1, ph: 5.2 },
];

export class Match {
  cfg: MatchConfig;
  rng: Rng;
  user: Ent[] = [];
  opp: Ent[] = [];
  all: Ent[] = [];
  ball = new Ball();
  stadium: HTMLCanvasElement;
  weather: WeatherLayer;
  wfx: WeatherFx;
  /** Afición de la grada pequeña del Ceferino (px de mundo). */
  standFans: Fan[] = [];
  theme: StadiumTheme;
  cam = { x: 0, y: 0 };
  /** Aumento de la cámara (1 normal; menos, alejada). */
  camK = 1;
  /** Posesiones rivales sin ataque con guion que faltan (tras uno, nunca dos seguidos). */
  scriptCool = 0;
  /** Dibujando el mundo (ya escalado por camK): toScreen da píxeles sin escalar. */
  private worldPass = false;
  /** Lado abierto de la última fase (para mantener la línea entre rucks). */
  lastSide: 1 | -1 | undefined;
  score: [number, number] = [0, 0];
  clock = 0;
  half: 1 | 2 = 1;
  phase = 1;
  mode: Mode;
  timeScale = 1;
  /** Ataque rival a x3: sale de Ajustes y se mantiene todo el partido aunque se cambie con el botón. */
  defFast = false;
  paused = false;
  t = 0;
  banners: Banner[] = [];
  floaters: Floater[] = [];
  confetti: Confetti[] = [];
  bubbles: Bubble[] = [];
  smoke: Smoke[] = [];
  bubbleT = 6;
  log: PlayLog = emptyLog();
  coach: { sprite: ReturnType<typeof makeSprite>; cheer: number } | null = null;
  firstReceiver: 0 | 1 = 0;
  finished = false;
  onEvent: (e: MatchEvent) => void = () => {};
  stats: MatchStats;
  pollo: Player | null = null;
  polloEnt: Ent | null = null;
  polloOnBench = false;
  /** Pollo callado: expulsado (roja por pesado) o se ha ido a casa. */
  polloGone = false;
  /** Pollo de aficionado en la banda (cuando no juegas con los Gorilas). */
  polloFan: { sprite: ReturnType<typeof makeSprite>; shown: boolean } | null = null;
  benchUser: { p: Player; sprite: ReturnType<typeof makeSprite> }[] = [];
  benchOpp: { p: Player; sprite: ReturnType<typeof makeSprite> }[] = [];
  linier: Ent | null = null;
  flagUp = 0;
  /** Con qué fuerza juega el rival: su nivel (como mucho 10) y, si es de otra categoría, lo que nos saca. */
  oppLevel: number;
  userLevel: number;
  kicker: Ent;
  firstPossession = true;
  flash = 0;
  /** Jugada de la línea pedida para la próxima melé o touch propia (se recuerda la última). */
  playCall: PlayCall = 'heineken';
  /** Últimas jugadas elegidas en el primer ruck (salen por defecto si no se toca nada). */
  podCall: PlayCall = 'rojo';
  lineCall: PlayCall = 'heineken';
  /** Touch propia: reducida (con tripleta de los que sobran) o completa, y la jugada de esa tripleta. Se recuerdan. */
  touchShort = false;
  touchPod: PlayCall = 'rojo';
  /** Sin menú de jugadas (tutorial, salvo la lección de jugadas): ni en el primer ruck ni en melé y touch. */
  noPlays = false;
  /** Jugadas pedidas con el botón de JUGADAS para el próximo ruck (se olvidan al perder el balón). */
  askedPlays: { pod: PlayCall | null; line: PlayCall | null } | null = null;
  /** Veces que se han elegido las jugadas tras ganar el primer ruck (para el tutorial). */
  playsChosen = 0;
  /** Dedo principal (para los modos de un solo dedo). */
  private primaryId: number | null = null;
  /** Tamaño de la grada para el ambiente sonoro (0..1). */
  crowdSize = 0.6;
  /** Grada de club (aficionados animando) o de estadio (si juega una selección, salvo en el Ceferino). */
  crowdKind: CrowdKind = 'club';
  /** Árbitro en el campo (tutorial): Pollo con el silbato. Si está, es el único que habla. */
  referee: Ent | null = null;
  /** Lo último jugado, para repetir los ensayos. */
  private rec = new Recorder();
  /** Guion del tutorial (lecciones). */
  director: Director | null = null;
  /** Texto del centro del marcador en lugar del reloj (tutorial). */
  hudLabel: string | null = null;

  constructor(cfg: MatchConfig) {
    // si la equipación del rival se confunde con la nuestra, juega con una de cambio lisa
    if (!cfg.kitsChosen) cfg = { ...cfg, oppKit: matchOppKit(cfg.userKit, cfg.oppKit, cfg.oppTeam?.colors ? kitOf(cfg.oppTeam, 'away') : undefined) };
    this.cfg = cfg;
    this.rng = new Rng(cfg.seed);
    this.oppLevel = cfg.oppLevel + (cfg.gap ?? 0);
    const headRng = new Rng(cfg.seed ^ 0x9e37);
    cfg.userXV.forEach((p, i) => this.user.push(new Ent(p, 0, i + 1, cfg.userKit, !!p.appearance.headgear && headRng.chance(p.appearance.headgear.chance))));
    cfg.oppXV.forEach((p, i) => this.opp.push(new Ent(p, 1, i + 1, cfg.oppKit, false)));
    this.all = [...this.user, ...this.opp];
    this.weather = new WeatherLayer(cfg.weather || 'clear', cfg.seed);
    this.wfx = WEATHER_FX[cfg.weather || 'clear'];
    for (const e of this.all) { e.maxSpeed *= this.wfx.speed; e.breathMul = this.wfx.breath; }
    const avg = (k: keyof Player['attributes']) => cfg.userXV.reduce((s, p) => s + (p.hiddenAttributes ?? p.attributes)[k], 0) / cfg.userXV.length;
    this.userLevel = (avg('tackling') + avg('speed') + avg('strength') + avg('passing')) / 4;
    this.kicker = this.user.find((e) => e.p.id === cfg.kickerId) || [...this.user].sort((a, b) => b.attr.kicking - a.attr.kicking)[0];
    this.stats = {
      tries: [0, 0], conversions: [0, 0], penalties: [0, 0], dropGoals: [0, 0], metres: 0, phases: 0, tacklesMade: 0,
      turnoversWon: 0, turnoversLost: 0, scrumsWon: 0, scrumsLost: 0, lineoutsWon: 0, lineoutsLost: 0, carries: {},
    };
    sfx.enabled = cfg.settings.sound;
    sfx.vibration = cfg.settings.vibration;
    this.defFast = !!cfg.settings.defenseFast;

    // Estadio
    const home = cfg.userIsHome ? cfg.userTeam : cfg.oppTeam;
    const away = cfg.userIsHome ? cfg.oppTeam : cfg.userTeam;
    const isCeferino = home.stadium === 'Ceferino Toribio de Yuncos';
    this.theme = {
      homeName: home.shortName || home.name, homeTla: home.teamId, isCeferino,
      crowdColors: isCeferino ? ['#FFFFFF', '#FF4FA3', '#FFFFFF', '#FF4FA3', '#1E7F43'] : [home.colors.primary, home.colors.secondary, '#888'],
      awayCrowdColors: [away.colors.primary, away.colors.secondary],
      boards: isCeferino ? ['AÚPA QUIJOTES', 'CEFERINO TORIBIO', 'GORILAS QUIJOTES', 'YUNCOS'] : [(home.shortName || home.name).toUpperCase(), 'RUGBY', cfg.venue.toUpperCase()],
      padColor: isCeferino ? COLORS.pink : home.colors.primary,
    };
    this.stadium = buildStadium(this.theme);
    this.standFans = isCeferino ? ceferinoFans(this.theme, 77, 80) : [];
    // la grada suena según el campo (la gente que cabe), no según quién juegue
    const venue = crowdOfVenue(cfg.venue || home.stadium);
    this.crowdSize = venue.size;
    this.crowdKind = venue.kind;

    // Banquillos, Pollo y Pak (linier)
    const all = cfg.allUserRoster;
    this.pollo = cfg.userXV.find(isPollo) ?? all.find(isPollo) ?? null;
    if (this.pollo) {
      this.polloEnt = this.user.find((e) => e.p.id === this.pollo!.id) || null;
      this.polloOnBench = !this.polloEnt;
    }
    this.benchUser = cfg.userBench.map((p) => ({ p, sprite: makeSprite(spriteKey(p.id, cfg.userKit, false), p.appearance, cfg.userKit, false) }));
    if (this.pollo && !this.polloEnt && !cfg.userBench.find((p) => p.id === this.pollo!.id)) {
      this.benchUser.push({ p: this.pollo, sprite: makeSprite(spriteKey(this.pollo.id, cfg.userKit, false), this.pollo.appearance, cfg.userKit, false) });
    }
    // sin Pollo en la plantilla (selecciones, otros clubes): viene igual, de aficionado, a la banda
    if (!this.pollo) {
      this.pollo = POLLO_FAN;
      this.polloFan = { sprite: makeSprite('pollo-fan', POLLO_FAN.appearance, FAN_KIT, false), shown: true };
    }
    if (isHouse(cfg.userTeam.teamId)) {
      this.coach = { sprite: makeSprite('coach-emma', COACH_LOOK, COACH_KIT, false), cheer: 0 };
    }
    if (cfg.referee) {
      // Tutorial: Pollo de árbitro. Ni míster ni Pollo en la banda: solo habla él.
      this.referee = new Ent(cfg.referee.player, 0, 0, cfg.referee.kit, false);
      this.referee.x = 44; this.referee.y = 42;
      this.coach = null;
      this.polloFan = null;
      this.bubbleT = 3;
    }
    this.benchOpp = cfg.oppBench.map((p) => ({ p, sprite: makeSprite(spriteKey(p.id, cfg.oppKit, false), p.appearance, cfg.oppKit, false) }));
    const pak = all.find((p) => p.traits?.includes('linesman'));
    if (pak && !cfg.userXV.find((p) => p.id === pak.id)) {
      const lk: Kit = { shirt: '#FFD54F', detail: '#111111', shorts: '#111111', socks: '#111111' };
      this.linier = new Ent(pak, 0, 0, lk, false);
      this.linier.x = 50; this.linier.y = FIELD_W + 1.6;
    }

    // Posición inicial: todos en su campo
    this.user.forEach((e, i) => { e.x = 30 + (i % 5) * 2; e.y = 10 + i * 3.4; });
    this.opp.forEach((e, i) => { e.x = 70 - (i % 5) * 2; e.y = 10 + i * 3.4; });
    this.mode = new IdleMode();
  }

  // ------------------------------------------------------------------ flujo
  get clockRate() {
    const real = { corta: 120, normal: 230, larga: 400 }[this.cfg.settings.matchLength];
    return 2400 / real / GAME_SPEED;
  }
  get halfEnd() { return this.half === 1 ? 2400 : 4800; }
  /**
   * Lo que el rival se sale de la escala de su liga (0 hasta nivel 10; 1 desde 20). Solo pasa en el partido rápido, al
   * cruzar categorías: un equipo de 3ª contra una selección.
   */
  get edge() { return clamp((this.oppLevel - 10) / 10, 0, 1); }
  get halfOver() { return this.clock >= this.halfEnd; }

  /** Comienzo de partido tras el sorteo. receiver: equipo que recibe el saque inicial. */
  start(receiver: 0 | 1) {
    this.firstReceiver = receiver;
    crowd.start(this.crowdSize, this.crowdKind);
    sfx.whistle(true);
    this.restart(receiver, '¡COMIENZA EL PARTIDO!');
  }

  startSecondHalf() {
    this.half = 2;
    this.clock = 2400;
    this.phase = 1;
    sfx.whistle(true);
    this.restart(this.firstReceiver === 0 ? 1 : 0, '2ª PARTE');
  }

  /** Comprueba fin de parte en balón muerto. Devuelve true si ha desviado el flujo. */
  private stoppage(): boolean {
    if (!this.halfOver || this.finished) return false;
    this.timeScale = 1;
    this.mode = new IdleMode();
    sfx.whistle(true);
    if (this.half === 1) {
      this.banner('¡DESCANSO!', `${this.score[0]} - ${this.score[1]}`, 2.2, '#FFD54F', () => this.onEvent({ type: 'halftime' }));
    } else {
      this.finished = true;
      this.banner('¡FINAL DEL PARTIDO!', `${this.score[0]} - ${this.score[1]}`, 2.6, '#FFD54F', () => this.onEvent({ type: 'fulltime' }));
    }
    return true;
  }

  /** Saque de centro de verdad: patada desde el medio campo, un equipo recibe y se sigue jugando. */
  restart(receiver: 0 | 1, title = 'SAQUE DE CENTRO') {
    if (this.stoppage()) return;
    this.phase = 1;
    const u = this.cfg.userTeam.teamId, o = this.cfg.oppTeam.teamId;
    const kicker: 0 | 1 = receiver === 0 ? 1 : 0;
    this.enter(() => new KickOff(this, kicker, 50, 'kickoff'), title,
      kicker === 0 ? `Saca ${u}: toca donde quieres patear` : `Saca ${o} · recibe ${u}`, kicker === 0 ? '#FF7043' : '#7CFC6A');
  }

  /** Saque de 22 (tras balón muerto o golpe fallado). team: quién saca. */
  dropOut(team: 0 | 1) {
    if (this.stoppage()) return;
    this.timeScale = 1;
    this.phase = 1;
    const u = this.cfg.userTeam.teamId, o = this.cfg.oppTeam.teamId;
    this.enter(() => new KickOff(this, team, team === 0 ? 22 : 78, 'dropout'), 'SAQUE DE 22',
      team === 0 ? `Saca ${u} desde su 22: toca donde quieres patear` : `Saca ${o} desde su 22`, '#FFFFFF');
  }

  /**
   * Entra en una jugada nueva con pausa de colocación: crea el modo, toma las posiciones
   * a las que quiere a cada jugador, los devuelve a donde estaban y los hace caminar hasta allí.
   */
  enter(make: () => Mode, title: string, sub: string, color = '#FFFFFF', plays = false) {
    let next!: Mode;
    const dest = this.spots(() => { next = make(); });
    this.timeScale = 1;
    this.mode = new ArrangeMode(this, next, dest, title, sub, color, plays);
  }

  /** Sitios a los que lleva a cada jugador `place`, que los coloca; luego los devuelve a donde estaban. */
  spots(place: () => void): Map<Ent, { x: number; y: number }> {
    const prev = this.all.map((e) => ({ e, x: e.x, y: e.y, vx: e.vx, vy: e.vy }));
    place();
    const dest = new Map<Ent, { x: number; y: number }>();
    for (const { e, x, y, vx, vy } of prev) {
      const moved = Math.abs(e.x - x) > 0.01 || Math.abs(e.y - y) > 0.01;
      dest.set(e, moved ? { x: e.x, y: e.y } : { x: e.tx, y: e.ty });
      e.x = x; e.y = y; e.vx = vx; e.vy = vy;
    }
    return dest;
  }

  /** Posesión del usuario. dead=true si viene de balón muerto (comprueba fin de parte). */
  userBall(x: number, y: number, kind: SetKind, dead: boolean, opts: UserBallOpts = {}) {
    if (dead && this.stoppage()) return;
    this.timeScale = 1;
    const u = this.cfg.userTeam.teamId;
    // Juego continuo: ruck tras ruck, melé y touch ganadas, recogida del saque... sin pausa ni recolocación
    if (opts.continuous || (kind === 'ruck' && this.mode.name === 'PHASE_PLAY')) { this.mode = new OpenPlay(this, x, y, kind, true, opts); return; }
    const sub = kind === 'tap' ? 'Golpe rápido: ¡a por ellos!' : kind === 'restart' ? `Balón para ${u}: ¡atacamos!` : `${u} recupera el balón: ¡atacamos!`;
    this.enter(() => new OpenPlay(this, x, y, kind, false, opts), '¡ATACAMOS!', sub, '#7CFC6A');
  }

  oppBall(x: number, reason: string, dead = false, opts: OppBallOpts = {}) {
    if (dead && this.stoppage()) return;
    this.timeScale = 1;
    this.phase = 1;
    this.askedPlays = null;
    const o = this.cfg.oppTeam.teamId;
    if (opts.continuous) { this.mode = new OppDrive(this, x, reason, opts); return; }
    this.enter(() => new OppDrive(this, x, reason, opts), 'DEFENDEMOS', `Ataca ${o}: toca en el anillo para hacer el placaje`, '#FF7043');
  }

  scrum(x: number, y: number, userFeed: boolean) {
    if (this.stoppage()) return;
    this.timeScale = 1;
    const who = userFeed ? this.cfg.userTeam.teamId : this.cfg.oppTeam.teamId;
    this.enter(() => new ScrumMode(this, clamp(x, 5, 95), clamp(y, 15, 55), userFeed), 'MELÉ', userFeed ? 'Introducimos nosotros' : `Introduce ${who} · los delanteros se agrupan`, '#FFD54F', userFeed);
  }

  lineout(x: number, side: 'top' | 'bottom', userThrow: boolean) {
    if (this.stoppage()) return;
    this.timeScale = 1;
    this.flagUp = 2.5;
    const who = userThrow ? this.cfg.userTeam.teamId : this.cfg.oppTeam.teamId;
    this.enter(() => new LineoutMode(this, clamp(x, 5, 95), side, userThrow), 'TOUCH', userThrow ? 'Sacamos nosotros' : `Saca ${who} · se forma la fila`, '#FFD54F', userThrow);
  }

  goalKick(x: number, y: number, type: 'conversion' | 'penalty') {
    this.timeScale = 1;
    this.mode = new GoalKick(this, x, y, type);
    if (this.rng.chance(0.6)) this.polloKick();
  }

  penalty(x: number, y: number, reason: string) {
    if (this.stoppage()) return;
    this.timeScale = 1;
    this.mode = new PenaltyChoice(this, clamp(x, 5, 95), clamp(y, 5, 65), reason);
  }

  /** Puntos y celebración. */
  addScore(team: 0 | 1, pts: number, kind: 'try' | 'conv' | 'pen' | 'drop') {
    this.score[team] += pts;
    const idx = team;
    if (kind === 'try') this.stats.tries[idx]++;
    if (kind === 'conv') this.stats.conversions[idx]++;
    if (kind === 'pen') this.stats.penalties[idx]++;
    if (kind === 'drop') this.stats.dropGoals[idx]++;
  }

  userTry(scorer: Ent, x: number, y: number) {
    this.addScore(0, 5, 'try');
    this.rec.markTry();
    sfx.whistle(); sfx.cheer(); sfx.fanfare();
    this.celebrate(0);
    if (this.coach) this.coach.cheer = 2.5;
    this.say(this.rng.chance(0.5) ? 'Bueno... no ha estado mal. Yo lo hacía mejor' : '¡Eso es! ¡Como yo os enseñé!');
    this.banner('¡ENSAYO!', `${displayName(scorer.p)} · ${this.cfg.userTeam.teamId} ${this.score[0]} - ${this.score[1]}`, 2.4, COLORS.pink, () => {
      const kick = () => this.goalKick(x, y, 'conversion');
      // repetición de la jugada (en el tutorial no: ahí manda el guion)
      const clip = this.referee ? null : this.rec.take();
      if (!clip) { kick(); return; }
      this.timeScale = 1;
      this.confetti = [];
      this.mode = new ReplayMode(this, clip, scorer, kick);
      this.snapCamera();
    });
  }

  celebrate(team: 0 | 1) {
    const ents = team === 0 ? this.user : this.opp;
    for (const e of ents) if (e.canAct) { e.state = 'cheer'; e.timer = 2.2; }
    const cols = team === 0 && isHouse(this.cfg.userTeam.teamId) ? ['#FF4FA3', '#FFFFFF', '#1E7F43', '#D9F99D'] : [this.cfg.userKit.shirt, this.cfg.userKit.detail, '#FFD54F'];
    if (team === 0) for (let i = 0; i < 90; i++) {
      this.confetti.push({ x: this.rng.range(0, VIEW_W), y: this.rng.range(-40, 10) + HUD_H, vx: this.rng.range(-20, 20), vy: this.rng.range(20, 60), c: this.rng.pick(cols), life: this.rng.range(1.5, 3) });
    }
  }

  banner(textStr: string, sub: string | undefined, dur: number, color = '#FFFFFF', cb?: () => void) {
    this.banners.push({ text: textStr, sub, t: 0, dur, color, cb });
  }
  /** Momento especial de nuestra jugada (hace `ago` segundos): si acaba en ensayo, la repetición lo enseña de cerca. */
  highlight(kind: Moment, ago = 0) { this.rec.mark(kind, ago); }
  float(textStr: string, x: number, y: number, color = '#FFFFFF') {
    this.floaters.push({ text: textStr, x, y, t: 0, color });
  }
  say(line?: string) {
    if (this.referee) {
      const t = line ?? (this.director ? this.director.line() : '');
      this.bubbleT = this.rng.range(5, 9);
      if (!t) return;
      this.bubbles = [{ text: t, t: clamp(t.length * 0.065, 2.6, 6), who: this.referee }];
      return;
    }
    if (!this.pollo || this.polloGone) return;
    // en el equipo de los Pollos, cualquiera de los que están en el campo
    const on = this.polloEnt ? this.user.filter((e) => isPollo(e.p) && e.state !== 'out') : [];
    const who: Ent | 'bench' | 'fan' = on.length > 1 ? this.rng.pick(on) : this.polloEnt || (this.polloFan ? 'fan' : 'bench');
    // la primera vez que habla solo (una vez por móvil), cuenta él mismo cómo callarle y lo que cuesta
    const t = line || this.polloPauseLine() || this.polloLine();
    // lo que se tarda en leerlo jugando: las pullas largas duraban lo mismo que las cortas
    this.bubbles = [...this.bubbles.filter((b) => b.who === 'coach'), { text: t, t: clamp(t.length * 0.06, 3.2, 6.5), who }];
    this.bubbleT = this.rng.range(10, 18);
  }

  /** Dónde está Pollo ahora (lo que pasa si se le manda callar): en el campo, en el banquillo, en la grada o ya callado. */
  get polloWhere(): 'campo' | 'banquillo' | 'grada' | null {
    if (this.referee || !this.pollo || this.polloGone) return null;
    if (this.polloFan) return 'grada';
    return this.polloEnt && this.polloEnt.state !== 'out' ? 'campo' : 'banquillo';
  }

  /** Frase con la que Pollo explica que se le calla desde la pausa (solo la primera vez en este móvil). */
  private polloPauseLine(): string | null {
    const KEY = 'gqj_pollo_pausa';
    try { if (localStorage.getItem(KEY)) return null; localStorage.setItem(KEY, '1'); } catch { return null; }
    const w = this.polloWhere;
    return w === 'campo' ? '¿Que hablo mucho? Pues dadle a la pausa y mandadme callar. Eso sí: me sacan roja y jugáis con catorce.'
      : w === 'grada' ? '¿Que hablo mucho? Pues dadle a la pausa y mandadme callar... y me voy al bar.'
      : '¿Que hablo mucho? Pues dadle a la pausa y mandadme callar... y me voy a casa, ¿eh?';
  }

  /** Frase al azar: la mitad de las veces se mete con alguien que está en el campo. */
  private polloLine(): string {
    if (this.polloFan) {
      const on = this.user.filter((e) => e.state !== 'out');
      if (on.length && this.rng.chance(0.55)) {
        const e = this.rng.pick(on);
        const pool = e.pos >= 9 && this.rng.chance(0.6) ? POLLO_FAN_BACK_JABS : POLLO_FAN_JABS;
        return this.rng.pick(pool).replace('{n}', shortName(e.p));
      }
      return this.rng.pick(POLLO_FAN_LINES);
    }
    const own = POLLO_TEAM_LINES[this.cfg.userTeam.teamId];
    if (own && this.rng.chance(0.45)) return this.rng.pick(own);
    const key = (p: Player) => (p.nickname && p.nickname !== '-' ? p.nickname : p.name.split(' ')[0]).trim();
    const targets = this.user.filter((e) => e.state !== 'out' && e !== this.polloEnt && POLLO_JABS[key(e.p)]);
    if (targets.length && this.rng.chance(0.5)) return this.rng.pick(POLLO_JABS[key(this.rng.pick(targets).p)]);
    return this.rng.pick(POLLO_LINES);
  }
  polloKick() { this.say(this.rng.pick(this.polloFan ? POLLO_FAN_KICK : POLLO_KICK)); }

  /** Botón de pausa: «Que Pollo cierre la boca». En el campo: roja por pesado. En el banquillo: se va a casa. */
  shutPollo(): string {
    if (this.referee) {
      // al árbitro no le calla nadie
      this.bubbles = [{ text: '¿Callarme a mí? ¡Que soy el árbitro! Amarilla para ti, por listo.', t: 3.8, who: this.referee }];
      this.bubbleT = 7;
      sfx.whistle();
      return 'arbitro';
    }
    if (!this.pollo || this.polloGone) return '';
    const e = this.polloEnt;
    if (e && e.state !== 'out') {
      const others = this.user.some((x) => x !== e && isPollo(x.p) && x.state !== 'out');
      this.bubbles = [{ text: others ? '¡Que ha sido el otro Pollo!' : '¡Pero si yo no he dicho nada!', t: 2.5, who: e }];
      this.polloGone = true;
      sfx.whistle();
      this.banner('¡ROJA A POLLO!', 'Expulsado por pesado · jugáis con 14', 2.2, '#FF5252', () => {
        e.state = 'out'; e.x = -30; e.y = FIELD_W + 6;
        if (this.ball.holder === e) this.ball.holder = null;
      });
      return 'roja';
    }
    const fan = this.polloFan;
    this.bubbles = [{ text: fan ? '¡Pues me voy al bar! ¡Ahí os quedáis, profesionales!' : '¡Pues me voy a casa! ¡Ahí os quedáis, desagradecidos!', t: 3, who: fan ? 'fan' : 'bench' }];
    this.polloGone = true;
    setTimeout(() => {
      if (fan) fan.shown = false;
      else this.benchUser = this.benchUser.filter((b) => b.p.id !== this.pollo!.id);
    }, 2600);
    return 'casa';
  }

  recordCarry(e: Ent, metres: number) {
    if (metres <= 0 || e.team !== 0) return;
    this.stats.metres += metres;
    const n = shortName(e.p);
    this.stats.carries[n] = (this.stats.carries[n] || 0) + metres;
  }

  // ------------------------------------------------------------------ bucle
  update(dtReal: number) {
    if (this.paused) return;
    // Ritmo más pausado: la simulación corre al GAME_SPEED del tiempo real (el reloj se compensa)
    const dt = dtReal * this.timeScale * GAME_SPEED;
    this.weather.update(dtReal);
    this.t += dtReal;
    // Banner bloqueante
    const b = this.banners[0];
    if (b) {
      b.t += dtReal;
      if (b.t >= b.dur) { this.banners.shift(); b.cb?.(); }
    }
    if (this.mode.clockRunning && !this.finished) this.clock += dt * this.clockRate;
    this.mode.update(dt);
    // la grada sigue el juego: murmullo en calma y sube con el balón cerca de una línea de ensayo
    let tension = 0;
    if (this.mode.clockRunning && !this.finished) tension = Math.max((this.ball.x - 68) / 30, ((32 - this.ball.x) / 30) * 0.85, 0);
    crowd.tension(tension, dtReal);
    // solo la posesión en juego: al cambiar de fase (melé, defensa, colocación) se empieza de cero
    if (this.mode.name === 'PHASE_PLAY') this.rec.record(this, dt);
    else this.rec.clear();
    if (this.referee) this.moveReferee(dt);
    // Linier: Pak sigue la línea del balón
    if (this.linier) {
      this.linier.moveTo(clamp(this.ball.x, 0, 100), FIELD_W + 1.6, 6, dt);
      this.linier.integrate(dt);
      this.flagUp = Math.max(0, this.flagUp - dt);
    }
    for (const f of this.floaters) { f.t += dt; }
    this.floaters = this.floaters.filter((f) => f.t < 1.3);
    for (const c of this.confetti) { c.x += c.vx * dtReal; c.y += c.vy * dtReal; c.vx += Math.sin(this.t * 5 + c.y) * 10 * dtReal; c.life -= dtReal; }
    this.confetti = this.confetti.filter((c) => c.life > 0 && c.y < 280);
    if (this.pollo || this.referee) {
      this.bubbleT -= dtReal;
      if (this.bubbleT <= 0) this.say();
    }
    if (this.coach) this.coach.cheer = Math.max(0, this.coach.cheer - dtReal);
    if (this.mode.name === 'PHASE_PLAY') this.log.attackT += dtReal;
    else if (this.mode.name === 'OPP_DRIVE') this.log.defenceT += dtReal;
    for (const bb of this.bubbles) bb.t -= dtReal;
    this.bubbles = this.bubbles.filter((bb) => bb.t > 0);
    if (this.theme.isCeferino) updateSmoke(this.smoke, wx(117, 30), wy(30), dtReal, () => this.rng.next());
    this.flash = Math.max(0, this.flash - dtReal);
    // Cámara
    const k = Math.min(1, dtReal * 5);
    const zk = this.mode.viewK?.() ?? 1;
    this.camK = Math.abs(this.camK - zk) < 0.002 ? zk : lerp(this.camK, zk, Math.min(1, dtReal * 3));
    const t = this.camTarget();
    this.cam.x = lerp(this.cam.x, t.x, k);
    this.cam.y = lerp(this.cam.y, t.y, k);
    this.director?.update(dtReal);
  }

  /** El árbitro sigue el juego por detrás del balón y a un lado, sin tapar al portador. */
  private moveReferee(dt: number) {
    const r = this.referee!;
    const b = this.ball;
    const side = b.y < 35 ? 1 : -1;
    const tx = clamp(b.x - 5, -3, 103), ty = clamp(b.y + side * 8, 3, 67);
    if (r.dist(tx, ty) > 1.5) r.moveTo(tx, ty, 6.5, dt); else r.steer(0, 0, dt, 8);
    r.integrate(dt);
    if (Math.abs(r.vx) < 0.4) r.facing = b.x >= r.x ? 1 : -1;
  }

  /** Esquina de la cámara (px de mundo) para el foco del modo, con lo que se ve según el aumento. */
  private camTarget() {
    const f = this.mode.focus ? this.mode.focus() : { x: this.ball.x, y: this.ball.y, lead: 60 };
    const vw = VIEW_W / this.camK, vh = PLAY_H / this.camK;
    return {
      x: clamp(wx(f.x, f.y) - vw / 2 + f.lead, 0, WORLD_W - vw),
      y: clamp(wy(f.y) - vh / 2 - 10, 0, Math.max(0, WORLD_H - vh)),
    };
  }

  snapCamera() {
    this.camK = this.mode.viewK?.() ?? 1;
    const t = this.camTarget();
    this.cam.x = t.x; this.cam.y = t.y;
  }

  // ------------------------------------------------------------------ coordenadas
  /** Metros -> píxel de pantalla (incluye HUD). */
  toScreen(x: number, y: number, z = 0) {
    const sx = wx(x, y) - this.cam.x, sy = wy(y) - this.cam.y - z * PX_Z;
    // con la cámara alejada, el mundo se dibuja escalado; lo de encima (paneles, toques) va en píxeles de pantalla
    const k = this.worldPass ? 1 : this.camK;
    return { sx: sx * k, sy: sy * k + HUD_H };
  }
  toWorld(sx: number, sy: number) {
    return toMeters(sx / this.camK + this.cam.x, (sy - HUD_H) / this.camK + this.cam.y);
  }

  // ------------------------------------------------------------------ render
  render(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = COLORS.hudBg;
    ctx.fillRect(0, 0, VIEW_W, 270);
    if (this.mode.renderScene) {
      this.mode.renderScene(ctx);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, HUD_H, VIEW_W, PLAY_H);
      ctx.clip();
      const zoom = this.mode.zoom?.();
      if (zoom) {
        ctx.translate(Math.round(VIEW_W / 2), HUD_H + PLAY_H / 2);
        ctx.scale(zoom.k, zoom.k);
        ctx.translate(-zoom.x, -zoom.y);
      } else if (this.camK !== 1) {
        ctx.translate(0, HUD_H);
        ctx.scale(this.camK, this.camK);
        ctx.translate(0, -HUD_H);
      }
      this.worldPass = true;
      try { this.renderWorld(ctx); } finally { this.worldPass = false; }
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, HUD_H, VIEW_W, PLAY_H);
    ctx.clip();
    this.weather.render(ctx);
    ctx.restore();
    this.mode.renderOverlay?.(ctx);
    if (this.mode.menuOpen?.()) this.renderBubbles(ctx);
    if (!this.mode.renderScene) this.renderCarrierTag(ctx);
    this.renderConfetti(ctx);
    this.renderHud(ctx);
    this.renderBanner(ctx);
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${(this.flash * 0.8).toFixed(2)})`;
      ctx.fillRect(0, HUD_H, VIEW_W, PLAY_H);
    }
    this.director?.render(ctx);
  }

  renderWorld(ctx: CanvasRenderingContext2D) {
    const cx = Math.round(this.cam.x), cy = Math.round(this.cam.y);
    // con la cámara alejada se ve más mundo (sin pasarse del estadio)
    const vw = Math.min(WORLD_W - cx, Math.ceil(VIEW_W / this.camK)), vh = Math.min(WORLD_H - cy, Math.ceil(PLAY_H / this.camK));
    ctx.save();
    ctx.translate(0, HUD_H);
    ctx.drawImage(this.stadium, cx, cy, vw, vh, 0, 0, vw, vh);
    for (const f of this.standFans) {
      const fx = f.x - cx;
      if (fx > -8 && fx < vw + 8) drawFan(ctx, fx, f.y - cy, f, this.t);
    }
    // Marcador del estadio
    const u = this.cfg.userTeam.teamId, o = this.cfg.oppTeam.teamId;
    const homeScore = this.cfg.userIsHome ? `${u} ${pad(this.score[0])}-${pad(this.score[1])} ${o}` : `${o} ${pad(this.score[1])}-${pad(this.score[0])} ${u}`;
    const title = this.theme.isCeferino ? 'CEFERINO TORIBIO' : this.theme.homeName.toUpperCase();
    drawScoreboard(ctx, wx(this.theme.isCeferino ? 80 : 50, 0) - cx, 6 - cy, title, homeScore);
    // Sombras
    for (const e of this.referee ? [...this.all, this.referee] : this.all) {
      const s = this.toScreen(e.x, e.y);
      ellipse(ctx, s.sx, s.sy - HUD_H, e.state === 'down' ? 6 : 4, 1, 'rgba(0,0,0,0.3)');
    }
    const bs = this.toScreen(this.ball.x, this.ball.y);
    if (this.ball.state !== 'held') ellipse(ctx, bs.sx, bs.sy - HUD_H, 2, 1, 'rgba(0,0,0,0.3)');
    ctx.restore();

    ctx.save();
    ctx.translate(0, 0);
    this.mode.renderUnder?.(ctx);
    ctx.restore();

    // Capas con orden por profundidad (eje Y)
    type D = { d: number; draw: () => void };
    const list: D[] = [];
    for (const e of this.all) list.push({ d: e.y, draw: () => this.drawEnt(ctx, e) });
    if (this.linier) list.push({ d: this.linier.y, draw: () => this.drawLinier(ctx) });
    if (this.referee) list.push({ d: this.referee.y, draw: () => this.drawEnt(ctx, this.referee!) });
    list.push({ d: this.ball.y + 0.05, draw: () => this.drawBall(ctx) });
    for (const xl of [0, 100]) list.push({ d: 35, draw: () => drawPosts(ctx, xl, cx, cy - HUD_H, this.theme.padColor) });
    if (this.theme.isCeferino) {
      list.push({ d: 30, draw: () => { const s = this.toScreen(117, 30); drawBBQ(ctx, s.sx, s.sy, this.t); } });
      list.push({ d: 15, draw: () => { const s = this.toScreen(122, 15); drawBarHut(ctx, s.sx, s.sy, this.t); } });
      for (const f of BBQ_FANS) list.push({ d: f.y, draw: () => { const s = this.toScreen(f.x, f.y); drawFan(ctx, s.sx, s.sy, f, this.t); } });
    }
    list.push({ d: FIELD_W + 6, draw: () => this.drawBenches(ctx) });
    if (this.polloFan?.shown) list.push({ d: FAN_Y, draw: () => this.drawPolloFan(ctx) });
    if (this.coach) list.push({ d: COACH_Y, draw: () => this.drawCoach(ctx) });
    list.sort((a, b) => a.d - b.d);
    for (const it of list) it.draw();

    if (this.theme.isCeferino) drawSmoke(ctx, this.smoke, cx, cy - HUD_H);
    this.mode.renderOver?.(ctx);

    for (const f of this.floaters) {
      const s = this.toScreen(f.x, f.y);
      textOutline(ctx, f.text, s.sx, s.sy - 26 - f.t * 14, f.color, '#000', 'center', false);
    }
    // los bocadillos de Pollo, con un menú en pantalla, van por encima (si no, el panel los emborrona)
    if (!this.mode.menuOpen?.()) this.renderBubbles(ctx);
  }

  drawEnt(ctx: CanvasRenderingContext2D, e: Ent) {
    if (e.state === 'out') return;
    const s = this.toScreen(e.x, e.y, e.z);
    const set = e.sprite;
    const frames = e.facing === 1 ? set.right : set.left;
    const f = e.frame();
    const img = frames[f];
    if (f === 3) ctx.drawImage(img, Math.round(s.sx - img.width / 2), Math.round(s.sy - img.height + 1));
    else ctx.drawImage(img, Math.round(s.sx - set.w / 2), Math.round(s.sy - set.h + 1));
    // gotas de sudor si va asfixiado
    if (e.runMul < 0.97 && e.canAct && this.mode.name !== 'REPLAY') {
      const top = Math.round(s.sy - set.h - 1), ph = Math.floor(this.t * 6) % 3;
      ctx.fillStyle = '#7FC8FF';
      ctx.fillRect(Math.round(s.sx) - 5, top + ph, 1, 2);
      ctx.fillRect(Math.round(s.sx) + 5, top + ((ph + 1) % 3), 1, 2);
    }
  }

  drawBall(ctx: CanvasRenderingContext2D) {
    const b = this.ball;
    if (b.state === 'held' && b.holder?.state === 'down' && this.mode.name !== 'PHASE_PLAY' && this.mode.name !== 'REPLAY') return;
    const s = this.toScreen(b.x, b.y, b.z);
    const x = Math.round(s.sx), y = Math.round(s.sy) - 2;
    // Ovalado: en el aire gira; en mano o suelo, tumbado
    const ang = b.state === 'air' || b.state === 'pass' ? this.t * 10 : Math.PI / 2;
    rugbyBall(ctx, x, y + 1, 3.2, 2.1, ang);
  }

  drawLinier(ctx: CanvasRenderingContext2D) {
    const e = this.linier!;
    this.drawEnt(ctx, e);
    const s = this.toScreen(e.x, e.y);
    const up = this.flagUp > 0;
    const fx = Math.round(s.sx + 4), fy = Math.round(s.sy - e.sprite.h - (up ? 6 : -6));
    ctx.fillStyle = '#5D4037';
    ctx.fillRect(fx, fy, 1, 8);
    ctx.fillStyle = Math.floor(this.t * 6) % 2 && up ? '#FF5252' : '#FFEB3B';
    ctx.fillRect(fx + 1, fy, 4, 3);
  }

  drawCoach(ctx: CanvasRenderingContext2D) {
    const c = this.coach!;
    const s = this.toScreen(COACH_X, COACH_Y);
    // mira hacia el balón; celebra los ensayos (fotograma 5 = brazos arriba)
    const right = this.ball.x >= COACH_X;
    const frames = right ? c.sprite.right : c.sprite.left;
    const img = frames[c.cheer > 0 && Math.floor(this.t * 6) % 2 === 0 ? 5 : 0];
    ellipse(ctx, s.sx, s.sy, 4, 1, 'rgba(0,0,0,0.3)');
    ctx.drawImage(img, Math.round(s.sx - c.sprite.w / 2), Math.round(s.sy - c.sprite.h + 1));
  }

  /** Pollo de aficionado: en la banda, con la camiseta rosa del club; da saltos cuando marcamos. */
  drawPolloFan(ctx: CanvasRenderingContext2D) {
    const f = this.polloFan!;
    const s = this.toScreen(FAN_X, FAN_Y);
    const right = this.ball.x >= FAN_X;
    const frames = right ? f.sprite.right : f.sprite.left;
    const talking = this.bubbles.some((b) => b.who === 'fan');
    const cheer = this.confetti.length > 0;
    const img = frames[(cheer || talking) && Math.floor(this.t * 5) % 2 === 0 ? 5 : 0];
    const hop = cheer && Math.floor(this.t * 6) % 2 === 0 ? 1 : 0;
    ellipse(ctx, s.sx, s.sy, 4, 1, 'rgba(0,0,0,0.3)');
    ctx.drawImage(img, Math.round(s.sx - f.sprite.w / 2), Math.round(s.sy - f.sprite.h + 1 - hop));
  }

  drawBenches(ctx: CanvasRenderingContext2D) {
    const draw = (arr: { p: Player; sprite: ReturnType<typeof makeSprite> }[], x0: number, facing: 1 | -1) => {
      arr.forEach((b, i) => {
        const s = this.toScreen(x0 + i * 1.0, FIELD_W + 3.5);
        const img = (facing === 1 ? b.sprite.right : b.sprite.left)[0];
        const bob = this.mode.name === 'CONVERSION' ? 0 : 0;
        ctx.drawImage(img, Math.round(s.sx - b.sprite.w / 2), Math.round(s.sy - b.sprite.h + 12 - bob));
      });
      const l = this.toScreen(x0 - 0.5, FIELD_W + 3.5), r = this.toScreen(x0 + 8, FIELD_W + 3.5);
      ctx.fillStyle = '#20232A';
      ctx.fillRect(Math.round(l.sx), Math.round(l.sy + 6), Math.round(r.sx - l.sx), 6);
      ctx.fillStyle = '#6F7682';
      ctx.fillRect(Math.round(l.sx), Math.round(l.sy + 10), Math.round(r.sx - l.sx), 2);
    };
    draw(this.benchUser, 36.5, 1);
    draw(this.benchOpp, 56.5, -1);
  }

  renderConfetti(ctx: CanvasRenderingContext2D) {
    for (const c of this.confetti) { ctx.fillStyle = c.c; ctx.fillRect(Math.round(c.x), Math.round(c.y), 2, 1); }
  }

  /** Nombre del jugador que lleva el balón, abajo en el centro. */
  renderCarrierTag(ctx: CanvasRenderingContext2D) {
    const h = this.ball.holder;
    if (!h || this.ball.state !== 'held') return;
    const kit = h.team === 0 ? this.cfg.userKit : this.cfg.oppKit;
    const label = `${h.p.dorsal} ${displayName(h.p).toUpperCase()}`;
    ctx.font = FONT;
    const w = Math.ceil(ctx.measureText(label).width) + 16;
    const x = Math.round(VIEW_W / 2 - w / 2), y = VIEW_H - 13;
    ctx.fillStyle = 'rgba(5,5,5,0.85)';
    ctx.fillRect(x, y, w, 12);
    ctx.fillStyle = h.team === 0 ? COLORS.pink : '#BBBBBB';
    ctx.fillRect(x, y, w, 1);
    ctx.fillStyle = kit.shirt; ctx.fillRect(x + 3, y + 3, 4, 7);
    ctx.fillStyle = kit.detail; ctx.fillRect(x + 3, y + 5, 4, 2);
    text(ctx, label, x + 10, y + 3, '#FFFFFF');
    // aguante de la carrera (solo nuestros portadores)
    if (h.team === 0 && this.mode.name !== 'REPLAY') {
      const f = clamp(1 - h.runM / (h.runFresh + 25), 0, 1);
      ctx.fillStyle = '#222'; ctx.fillRect(x, y - 3, w, 3);
      ctx.fillStyle = f > 0.5 ? '#3FBF5F' : f > 0.25 ? '#FFD54F' : '#E5533B';
      ctx.fillRect(x, y - 3, Math.round(w * f), 3);
      if (h.runMul < 0.97) {
        const hs = this.toScreen(h.x, h.y, h.z);
        textOutline(ctx, '¡SIN AIRE!', clamp(hs.sx, 30, VIEW_W - 30), clamp(hs.sy - 34, HUD_H + 2, VIEW_H - 30), '#E5533B', '#000', 'center', false);
      }
    }
  }

  renderHud(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = COLORS.hudBg;
    ctx.fillRect(0, 0, VIEW_W, HUD_H);
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, HUD_H - 1, VIEW_W, 1);
    const u = this.cfg.userTeam.teamId, o = this.cfg.oppTeam.teamId;
    ctx.fillStyle = this.cfg.userKit.shirt; ctx.fillRect(4, 5, 4, 8);
    ctx.fillStyle = this.cfg.userKit.detail; ctx.fillRect(4, 8, 4, 2);
    const sc = `${u} ${pad(this.score[0])} - ${pad(this.score[1])} ${o}`;
    text(ctx, sc, 11, 5, '#FFFFFF');
    ctx.font = FONT;
    const sx = Math.round(11 + ctx.measureText(sc).width + 3);
    ctx.fillStyle = this.cfg.oppKit.shirt; ctx.fillRect(sx, 5, 4, 8);
    ctx.fillStyle = this.cfg.oppKit.detail; ctx.fillRect(sx, 8, 4, 2);
    const mins = Math.floor(this.clock / 60), secs = Math.floor(this.clock % 60);
    text(ctx, this.hudLabel ?? `${this.half === 1 ? '1ª PARTE' : '2ª PARTE'} ${pad(mins)}:${pad(secs)}`, VIEW_W / 2 - 48, 5, this.halfOver ? '#FF7043' : '#FFD54F', 'center');
    drawWeatherIcon(ctx, this.weather.kind, VIEW_W / 2 + 12, 5, this.t);
    const right = this.mode.hudRight ? this.mode.hudRight() : `FASE ${this.phase}`;
    text(ctx, right, VIEW_W - 4, 5, '#7CFC6A', 'right');
    // Pausa: botón grande bajo el marcador
    const pb = PAUSE_BTN;
    ctx.fillStyle = '#151518';
    ctx.fillRect(pb.x, pb.y, pb.w, pb.h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(pb.x, pb.y, pb.w, 1); ctx.fillRect(pb.x, pb.y + pb.h - 1, pb.w, 1);
    ctx.fillRect(pb.x, pb.y, 1, pb.h); ctx.fillRect(pb.x + pb.w - 1, pb.y, 1, pb.h);
    ctx.fillRect(pb.x + 9, pb.y + 6, 3, pb.h - 12); ctx.fillRect(pb.x + pb.w - 12, pb.y + 6, 3, pb.h - 12);
  }

  private hitPause(x: number, y: number) {
    const pb = PAUSE_BTN;
    return (x >= pb.x - 6 && x <= pb.x + pb.w + 8 && y >= pb.y - 8 && y <= pb.y + pb.h + 8) || (y < HUD_H && x > VIEW_W / 2 && x < VIEW_W / 2 + 50);
  }

  renderBanner(ctx: CanvasRenderingContext2D) {
    const b = this.banners[0];
    if (!b) return;
    const inT = Math.min(1, b.t / 0.18);
    const outT = Math.min(1, (b.dur - b.t) / 0.18);
    const k = Math.min(inT, outT);
    const y = 100;
    ctx.fillStyle = `rgba(5,5,5,${(0.75 * k).toFixed(2)})`;
    ctx.fillRect(0, y - 6, VIEW_W, b.sub ? 40 : 30);
    ctx.fillStyle = b.color;
    ctx.fillRect(0, y - 6, Math.round(VIEW_W * k), 1);
    ctx.fillRect(VIEW_W - Math.round(VIEW_W * k), y + (b.sub ? 33 : 23), Math.round(VIEW_W * k), 1);
    const off = (1 - k) * (VIEW_W / 2);
    textOutline(ctx, b.text, VIEW_W / 2 - off, y, b.color);
    if (b.sub) text(ctx, b.sub, VIEW_W / 2 + off, y + 20, '#FFFFFF', 'center');
  }

  get blocking() { return this.banners.length > 0; }

  // ------------------------------------------------------------------ input
  pointerDown(x: number, y: number, id = 0) {
    if (this.hitPause(x, y)) { this.paused = true; this.onEvent({ type: 'pause' }); return; }
    if (this.director?.pointerDown(x, y)) return;
    if (this.primaryId === null) this.primaryId = id;
    if (this.blocking) { const b = this.banners[0]; if (b.t > 0.5 && b.t < b.dur - 0.2) b.t = b.dur - 0.2; return; }
    this.mode.pointerDown?.(x, y, id);
  }
  pointerMove(x: number, y: number, id = 0) {
    if (this.blocking) return;
    if (this.mode.multiTouch || id === this.primaryId) this.mode.pointerMove?.(x, y, id);
  }
  pointerUp(x: number, y: number, id = 0) {
    const prim = id === this.primaryId;
    if (prim) this.primaryId = null;
    if (this.blocking) return;
    if (this.mode.multiTouch || prim) this.mode.pointerUp?.(x, y, id);
  }
  key(code: string, down: boolean) {
    if (down && (code === 'Escape' || code === 'KeyP')) { this.paused = true; this.onEvent({ type: 'pause' }); return; }
    if (this.director?.key(code, down)) return;
    if (!this.blocking) this.mode.key?.(code, down);
  }

  /** Simula el tiempo restante (botón "Simular resto"). */
  private renderBubbles(ctx: CanvasRenderingContext2D) {
    for (const bb of this.bubbles) {
      if (bb.who === 'coach') {
        const s = this.toScreen(COACH_X, COACH_Y);
        bubble(ctx, `${bb.name}: ${bb.text}`, clamp(s.sx, 30, VIEW_W - 30), clamp(s.sy - 22, 60, 262));
      } else if (bb.who === 'fan') {
        const s = this.toScreen(FAN_X, FAN_Y);
        bubble(ctx, 'POLLO: ' + bb.text, clamp(s.sx, 30, VIEW_W - 30), clamp(s.sy - 14, 60, 262));
      } else if (bb.who === 'bench') {
        const s = this.toScreen(41, FIELD_W + 5);
        const sx = clamp(s.sx, 30, VIEW_W - 30), sy = clamp(s.sy - 14, 60, 262);
        bubble(ctx, 'POLLO: ' + bb.text, sx, sy);
      } else {
        const s = this.toScreen(bb.who.x, bb.who.y);
        bubble(ctx, 'POLLO: ' + bb.text, clamp(s.sx, 30, VIEW_W - 30), clamp(s.sy - 18, 50, 262), bb.who === this.referee ? 210 : 140);
      }
    }
  }

  simulateRest() {
    const remaining = Math.max(0, 4800 - this.clock) / 4800;
    const diff = clamp(this.userLevel - this.oppLevel, -7, 7);
    const lu = Math.max(0.2, 3.0 * Math.exp(diff * 0.27)) * remaining * 1.05;
    const lo = Math.max(0.2, 3.0 * Math.exp(-diff * 0.27)) * remaining;
    const pois = (l: number) => { let k = 0, p = 1; const L = Math.exp(-l); do { k++; p *= this.rng.next(); } while (p > L); return k - 1; };
    const tu = pois(lu), to = pois(lo);
    for (let i = 0; i < tu; i++) { this.addScore(0, 5, 'try'); if (this.rng.chance(0.4 + this.kicker.attr.kicking * 0.05)) this.addScore(0, 2, 'conv'); }
    for (let i = 0; i < to; i++) { this.addScore(1, 5, 'try'); if (this.rng.chance(0.35 + this.oppLevel * 0.045)) this.addScore(1, 2, 'conv'); }
    this.clock = 4800;
    this.half = 2;
    this.finished = true;
    this.mode = new IdleMode();
  }
}

function pad(n: number) { return String(n).padStart(2, '0'); }

class IdleMode implements Mode {
  name = 'IDLE';
  clockRunning = false;
  showField = true;
  update() {}
}

/** Estadios grandes (decenas de miles): ambiente de estadio, con cánticos. */
const BIG_VENUES = ['twickenham', 'stade de france', 'eden park', 'ellis park', 'principality', 'murrayfield', 'aviva', 'stadium australia',
  'stadio olimpico', 'nacional de japón', 'kai tak', 'amalfitani', 'jamor', 'meskhi', 'stade de genève', 'dignity health'];
/**
 * Cómo suena la grada en un campo: los grandes estadios, con su ambiente de cánticos; el resto, un grupo de aficionados,
 * más o menos lleno (un campo de club o el Ceferino, poca gente; un estadio mediano, más).
 */
export function crowdOfVenue(venue: string): { kind: CrowdKind; size: number } {
  const v = (venue || '').toLowerCase();
  if (v.includes('ceferino')) return { kind: 'club', size: 0.25 };
  if (BIG_VENUES.some((n) => v.includes(n))) return { kind: 'stadium', size: 1 };
  if (v.startsWith('campo')) return { kind: 'club', size: 0.4 };
  return { kind: 'club', size: 0.8 };
}
