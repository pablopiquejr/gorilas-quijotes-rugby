import type { Lineup, Pack, Player, SeasonSave } from '../data/types';
import { ATTR_KEYS } from '../data/types';
import { autoLineup } from '../data/positions';
import { loadLineup } from '../save/storage';

/**
 * Fatiga de temporada: para obligar a rotar la plantilla.
 *  - Cada partido seguido como titular suma 1 a la racha; descansar un partido la pone a 0.
 *  - Al completar MAX_STREAK (3) partidos seguidos, el jugador se lesiona y se pierde INJURY_GAMES partidos...
 *  - ...salvo que tenga Resistencia >= IRON_STAMINA: entonces no se lesiona, pero sigue jugando agotado
 *    y lo hace todo mucho peor hasta que descanse.
 */
export const MAX_STREAK = 3;
export const INJURY_GAMES = 2;
export const IRON_STAMINA = 8;

export interface Condition { streak: number; out: number }
export type FitState = 'fresh' | 'ok' | 'tired' | 'exhausted' | 'injured';

export interface FitInfo {
  state: FitState;
  streak: number;
  out: number;
  /** multiplicador de todas las estadísticas en el partido */
  factor: number;
  short: string;
  label: string;
  cls: string; // clase de color
  /** aviso de lo que pasará si juega el próximo partido */
  risk: string;
}

export const isIron = (p: Player) => p.attributes.stamina >= IRON_STAMINA;

export function conditionOf(save: SeasonSave | null | undefined, id: string): Condition {
  return save?.condition?.[id] || { streak: 0, out: 0 };
}

export function fitInfo(p: Player, save: SeasonSave | null | undefined): FitInfo {
  const c = conditionOf(save, p.id);
  if (c.out > 0) {
    return { state: 'injured', streak: 0, out: c.out, factor: 0, short: `LES ${c.out}`, label: `Lesionado: ${c.out} partido${c.out > 1 ? 's' : ''} de baja`, cls: 'red', risk: 'No puede jugar' };
  }
  if (c.streak >= MAX_STREAK) {
    return { state: 'exhausted', streak: c.streak, out: 0, factor: 0.65, short: 'AGOT', label: `Agotado (${c.streak} seguidos): rinde un 35 % menos`, cls: 'red', risk: 'Sigue agotado hasta que descanse' };
  }
  if (c.streak === MAX_STREAK - 1) {
    return {
      state: 'tired', streak: c.streak, out: 0, factor: 0.9, short: 'CANS', label: `Cansado (${c.streak} seguidos): rinde un 10 % menos`, cls: 'gold',
      risk: isIron(p) ? 'Si juega, acabará agotado (Res ≥ 8: no se lesiona)' : `Si juega, se lesiona (${INJURY_GAMES} partidos de baja)`,
    };
  }
  if (c.streak === 1) return { state: 'ok', streak: 1, out: 0, factor: 1, short: '●○○', label: '1 partido seguido', cls: 'lime', risk: '' };
  return { state: 'fresh', streak: 0, out: 0, factor: 1, short: 'FRESCO', label: 'Descansado', cls: 'lime', risk: '' };
}

/** Copia del jugador con las estadísticas rebajadas por la fatiga (para el partido). */
export function withFatigue(p: Player, save: SeasonSave | null | undefined): Player {
  const f = fitInfo(p, save).factor;
  if (f >= 1 || f <= 0) return p;
  const attributes = { ...p.attributes };
  for (const k of ATTR_KEYS) attributes[k] = Math.max(1, Math.round(attributes[k] * f));
  return { ...p, attributes };
}

export const available = (p: Player, save: SeasonSave | null | undefined) => conditionOf(save, p.id).out <= 0;

/**
 * Alineación automática que respeta la fatiga: sin lesionados, y evitando (si hay alternativa)
 * a quien se lesionaría o seguiría agotado.
 */
export function autoLineupFit(players: Player[], save: SeasonSave | null | undefined): Lineup {
  // 1º intento: solo los que no están al límite (cansados o agotados descansan)
  const rested = players.filter((p) => available(p, save) && !['tired', 'exhausted'].includes(fitInfo(p, save).state));
  const first = autoLineup(rested);
  if (first.starters.every((id) => !!id)) return first;
  const pool = players.filter((p) => available(p, save)).map((p) => {
    const fi = fitInfo(p, save);
    // para elegir, quien está al límite cuenta como mucho peor
    const k = fi.state === 'exhausted' ? 0.45 : fi.state === 'tired' ? (isIron(p) ? 0.8 : 0.5) : 1;
    if (k === 1) return p;
    const attributes = { ...p.attributes };
    for (const a of ATTR_KEYS) attributes[a] = attributes[a] * k;
    return { ...p, attributes };
  });
  return autoLineup(pool);
}

/** Alineación de la jornada para simular: la guardada si es válida y sin lesionados; si no, la automática. */
export function matchdayXV(pack: Pack, save: SeasonSave): string[] {
  const players = pack.roster.filter((p) => p.teamId === save.controlledTeamId);
  const ids = new Set(players.filter((p) => available(p, save)).map((p) => p.id));
  const l = loadLineup(pack.meta.id, save.controlledTeamId);
  if (l && l.starters.length === 15 && l.starters.every((id) => !!id && ids.has(id))) return l.starters as string[];
  return autoLineupFit(players, save).starters.filter(Boolean) as string[];
}

/**
 * Tras un partido del equipo controlado: suma racha a los titulares, descansa al resto y cura a los lesionados.
 * Devuelve los nombres de quienes se han lesionado.
 */
export function applyAfterMatch(pack: Pack, save: SeasonSave, xvIds: string[]): Player[] {
  const players = pack.roster.filter((p) => p.teamId === save.controlledTeamId);
  const xv = new Set(xvIds);
  const prev = save.condition || {};
  const next: Record<string, Condition> = {};
  const injured: Player[] = [];
  for (const p of players) {
    const c = prev[p.id] || { streak: 0, out: 0 };
    if (c.out > 0) { const out = c.out - 1; if (out > 0) next[p.id] = { streak: 0, out }; continue; }
    if (!xv.has(p.id)) continue; // descansa: racha a 0
    const streak = c.streak + 1;
    if (streak >= MAX_STREAK && !isIron(p)) { next[p.id] = { streak: 0, out: INJURY_GAMES }; injured.push(p); continue; }
    next[p.id] = { streak, out: 0 };
  }
  save.condition = next;
  return injured;
}
