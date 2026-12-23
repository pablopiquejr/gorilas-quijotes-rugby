export const SCHEMA_VERSION = 1;

export type AttrKey =
  | 'speed' | 'passing' | 'tackling' | 'stamina' | 'kicking' | 'catching' | 'scrum' | 'lineout' | 'strength';

export const ATTR_KEYS: AttrKey[] = ['speed', 'passing', 'tackling', 'stamina', 'kicking', 'catching', 'scrum', 'lineout', 'strength'];
export const ATTR_LABEL: Record<AttrKey, string> = {
  speed: 'Vel', passing: 'Pas', tackling: 'Pla', stamina: 'Res', kicking: 'Pat', catching: 'Rec', scrum: 'Mel', lineout: 'Tou', strength: 'Fue',
};
export const ATTR_NAME: Record<AttrKey, string> = {
  speed: 'Velocidad', passing: 'Pase', tackling: 'Placaje', stamina: 'Resistencia', kicking: 'Patada', catching: 'Recepción', scrum: 'Melé', lineout: 'Touch', strength: 'Fuerza',
};

export type Height = 'short' | 'medium' | 'tall';
export type Build = 'slim' | 'heavy';
export type SkinTone = 'fair' | 'light' | 'light-medium' | 'medium' | 'tan' | 'dark';
export type HairStyle = 'bald' | 'buzz' | 'short' | 'fringe' | 'long' | 'medium-long' | 'mullet' | 'curly' | 'curtains' | 'receding';
export type HairColor = 'none' | 'black' | 'dark-brown' | 'brown' | 'light-brown' | 'blond' | 'gray' | 'salt-pepper' | 'gray-brown' | 'red';
export type FacialStyle = 'none' | 'stubble' | 'beard' | 'light-beard' | 'full-beard' | 'long-beard' | 'goatee' | 'moustache' | 'goatee-moustache';

export interface Appearance {
  height: Height;
  build: Build;
  skinTone: SkinTone;
  hair: { style: HairStyle; color: HairColor };
  facialHair: { style: FacialStyle; color: HairColor };
  eyes?: 'dark' | 'blue' | 'green';
  headgear?: { color: string; chance: number } | null;
  teeColor?: string;
  kneePads?: boolean;
}

export interface Player {
  id: string;
  teamId: string;
  dorsal: number;
  name: string;
  nickname: string;
  position: string;
  preferredPositions: string[];
  playablePositions: string[];
  line: 'FORWARD' | 'BACK';
  attributes: Record<AttrKey, number>;
  appearance: Appearance;
  appearanceNotes?: Record<string, string>;
  specialRole?: string;
  bio?: string;
  traits?: string[];
  custom?: boolean;
  /** Estadísticas sin la mejora de la campaña (solo en la temporada de campaña ya montada). */
  baseAttributes?: Record<AttrKey, number>;
  /**
   * Valoración de verdad por detrás, que puede pasar de 10 (hasta 13): es con la que juega. Lo que se enseña sigue
   * siendo `attributes` (como mucho 10). Solo la llevan los equipos por encima de la escala (el Gorilas All Star).
   */
  hiddenAttributes?: Record<AttrKey, number>;
}

export interface TeamColors {
  primary: string; secondary: string; shorts: string;
  awayPrimary: string; awaySecondary: string; awayShorts: string;
}

export interface Team {
  teamId: string;
  name: string;
  leagueName?: string;
  shortName?: string;
  city: string;
  stadium: string;
  colors: TeamColors;
  isPlayerControlled: boolean;
  aiLevel: number | null;
  logo?: string | null;
  /** Grupo de 1ª fase (liga madrileña) */
  group?: string;
  /** Equipo inventado (no hay datos reales) */
  fictional?: boolean;
  /** Invitado (la Selección Española del final de la campaña): no sale en clasificaciones ni en la lista de rivales. */
  guest?: boolean;
  /** Selección nacional (plantilla real). */
  nation?: boolean;
  /** Selecciones: media de la plantilla tal cual viene; si se editan las estadísticas, el nivel se corrige con la diferencia. */
  levelRef?: number;
  /** Partido rápido: superioridad de un rival de otra categoría (0 = ninguna). Va aparte del nivel, que como mucho es 10. */
  gap?: number;
}

export interface MatchResult {
  homeScore: number; awayScore: number;
  homeTries: number; awayTries: number;
  simulated?: boolean;
  /** Eliminatoria empatada a los 80 minutos: quién gana la prórroga (sumada ya al marcador). */
  winner?: 'home' | 'away';
  decider?: 'extra';
}

export interface Fixture {
  id: string;
  round: number;
  date: string;
  time: string | null;
  homeTeamId: string;
  awayTeamId: string | null;
  venue: string | null;
  played: boolean;
  result: MatchResult | null;
  bye?: boolean;
  /**
   * Fase. Liga madrileña: P1 = 1ª fase; ASC = grupo de ascenso; PER = grupo de permanencia.
   * Torneos de selecciones: POOL = fase de grupos; R16, QF, SF, F = eliminatorias; 3P = tercer puesto.
   */
  stage?: 'P1' | 'ASC' | 'PER' | 'POOL' | KoStage;
  group?: string;
  /** Partido especial (la Selección Española en Yuncos): no cuenta para la clasificación. */
  special?: boolean;
}

export type KoStage = 'R16' | 'QF' | 'SF' | 'F' | '3P';

/** Formato de competición en dos fases (3ª Regional de Madrid). */
export interface MadridFormat { type: 'madrid-3r'; promoteTop: number; ascend: number; phase2Start: string; phase2Days: number }
/**
 * Torneo de selecciones: grupos a una vuelta y eliminatorias. Pasan los `advance` primeros de cada grupo
 * (y los `bestThirds` mejores terceros); el cuadro se arma por la clasificación de la fase de grupos.
 */
export interface CupFormat {
  type: 'cup';
  advance: number;
  bestThirds?: number;
  bronze?: boolean;
  ko: { stage: Exclude<KoStage, '3P'>; label: string; date: string }[];
  bronzeDate?: string;
  koTime?: string;
  /** Sedes neutrales (Mundial): si no hay, juega en casa el mejor clasificado. */
  venues?: string[];
  finalVenue?: string;
}

export interface PackMeta {
  schemaVersion: number;
  id: string;
  name: string;
  season?: string;
  competition?: string;
  mode: 'campaign' | 'tournament';
  controlledTeamId: string | null;
  description?: string;
  editable?: boolean;
  calibration?: { date: string; table: Array<Record<string, number | string>> };
  format?: MadridFormat | CupFormat;
  /** Avisos sobre los datos (plantillas antiguas o sin verificar). */
  notes?: string[];
  /** Mejora de los Gorilas en esta temporada de campaña: se suma a cada estadística (máx. 10). */
  growth?: number;
}

export interface PackIndexEntry { id: string; name: string; description: string; path: string; mode: string; kind?: 'nations' }
export interface PackIndex { version: string; schemaVersion: number; defaultPack: string; packs: PackIndexEntry[] }

export interface Pack {
  meta: PackMeta;
  teams: Team[];
  roster: Player[];
  schedule: Fixture[];
}

export type KitChoice = 'home' | 'away';

export interface Kit { shirt: string; detail: string; shorts: string; socks: string }

export function kitOf(team: Team, choice: KitChoice): Kit {
  const c = team.colors;
  return choice === 'home'
    ? { shirt: c.primary, detail: c.secondary, shorts: c.shorts, socks: c.primary }
    : { shirt: c.awayPrimary, detail: c.awaySecondary, shorts: c.awayShorts, socks: c.awayPrimary };
}

export interface Settings {
  difficulty: 'facil' | 'normal' | 'dificil';
  matchLength: 'corta' | 'normal' | 'larga';
  /** Ataque rival a x3 de serie (el botón >> del partido lo cambia). */
  defenseFast: boolean;
  forwardPassRule: 'block' | 'scrum';
  sound: boolean;
  /** Música 8 bits en los menús. */
  music: boolean;
  vibration: boolean;
  showHints: boolean;
  /** Versión de los ajustes: en la 2 los controles en pantalla pasan a estar apagados de serie. */
  settingsV?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  difficulty: 'normal', matchLength: 'normal', defenseFast: false, forwardPassRule: 'block', sound: true, music: true, vibration: true, showHints: false, settingsV: 2,
};

export interface StandingRow {
  teamId: string; J: number; G: number; E: number; P: number; TF: number; TC: number; EF: number; EC: number; BO: number; BD: number; PTS: number;
}

export interface MatchStats {
  tries: [number, number];
  conversions: [number, number];
  penalties: [number, number];
  dropGoals: [number, number];
  metres: number;
  phases: number;
  tacklesMade: number;
  turnoversWon: number;
  turnoversLost: number;
  scrumsWon: number; scrumsLost: number;
  lineoutsWon: number; lineoutsLost: number;
  topCarrier?: string;
  carries: Record<string, number>;
}

export interface SeasonSave {
  schemaVersion: number;
  packId: string;
  seasonIndex: number;
  controlledTeamId: string;
  createdAt: string;
  updatedAt: string;
  fixtures: Record<string, MatchResult>;
  lastStats?: MatchStats | null;
  history: Array<{ fixtureId: string; stats: MatchStats; for: number; against: number }>;
  /** Fatiga del equipo controlado: racha de partidos seguidos y partidos de baja por lesión. */
  condition?: Record<string, { streak: number; out: number }>;
  /** Lesionados en el último partido (para avisar). */
  lastInjured?: string[];
  /** Calendario de la 2ª fase, generado al acabar la 1ª según la clasificación. */
  phase2?: Fixture[];
  /** La partida ya usa el Grupo B real de 3ª Regional (migración de partidas antiguas). */
  realGroupB?: boolean;
  /** Modo Campaña: división, objetivo y equipos de cada división esta temporada. */
  campaign?: CampaignState;
}

/** 3 = 3ª Regional, 2 = 2ª División, 1 = 1ª División (lo más alto: DH y DH B no, que somos un equipo social). */
export type Division = 1 | 2 | 3;
/** realista: acaba al ser campeón de 1ª. reducida: acaba al ascender. */
export type CampaignGoal = 'realista' | 'reducida';
export type SeasonOutcome = 'up' | 'down' | 'stay' | 'champion';

export interface CampaignSeasonSummary {
  season: string; division: Division; pos: number; table: string; points: number; outcome: SeasonOutcome;
}

export interface CampaignState {
  /** Año de inicio de la temporada (2026 = 2026/2027). */
  year: number;
  division: Division;
  goal: CampaignGoal;
  /** Ya se ha elegido el objetivo al empezar esta temporada. */
  goalChosen: boolean;
  /** Modo pacífico: simulando se ganan todos los partidos y jugando los rivales son flojísimos (para ver el final). */
  peaceful?: boolean;
  /** Equipos de cada división esta temporada, por grupo ('A'/'B'; la 1ª solo 'A'). */
  pyramid: Record<Division, Record<string, string[]>>;
  /** Partida de antes de la campaña por divisiones: usa el calendario real de 3ª. */
  legacy?: boolean;
  /** Temporadas anteriores (para el resumen del final). */
  past: CampaignSeasonSummary[];
  /** Resultado de esta temporada, calculado al terminarla. */
  result?: { outcome: SeasonOutcome; pos: number; table: string; points: number; next: Division; nextPyramid: Record<Division, Record<string, string[]>>; champion: string; up: string[]; down: string[] };
  /** Final de campaña: copa -> partido contra España -> asado -> hecho. */
  finale?: { reason: 'champion' | 'ascent'; stage: 'cup' | 'special' | 'asado' | 'done' };
  /** Partido especial contra la Selección Española (se desbloquea tras la copa). */
  special?: Fixture;
}

export interface Lineup {
  starters: (string | null)[]; // índice 0..14 -> posición 1..15
  bench: string[];
  kicker: string | null;
}
