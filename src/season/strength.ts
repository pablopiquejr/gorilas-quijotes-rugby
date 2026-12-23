import type { AttrKey, Pack, Player } from '../data/types';
import { ATTR_KEYS } from '../data/types';
import { clampStat, playerAverage } from '../data/positions';

/**
 * Fuerza de cada categoría. Lo que se enseña (las estadísticas y la media de cada plantilla) nunca pasa de 10; por
 * detrás, cada equipo juega con un nivel que sí puede pasar de 10: el de su clasificación (aiLevel, 10 el primero de
 * cada grupo) más lo que suma su categoría. Las selecciones y el Gorilas All Star llegan como mucho a 13; los clubes
 * se quedan por debajo de cualquier selección.
 */
export const HIDDEN_MAX = 13;

/** Lo que suma la categoría al nivel de cada club (los Gorilas de 3ª, la base, no cambian). */
export const DIVISION_GAP: Record<1 | 2 | 3, number> = { 3: 0, 2: 0.5, 1: 1 };

/**
 * Media de las plantillas de 2ª y 1ª, del último al primero de la clasificación: por encima de los de 3ª (6,6-7,0), para
 * que al subir cueste más aunque los Gorilas también mejoren (+0,5 por temporada).
 */
const DIVISION_AVG: Record<1 | 2, [number, number]> = { 2: [7.2, 7.7], 1: [7.8, 8.3] };

/** Packs de datos de cada división de clubes. */
export const DIVISION_PACK: Record<string, 1 | 2 | 3> = { 'madrid-gorilas': 3, 'madrid-2div': 2, 'madrid-1div': 1 };

const squadAvg = (ps: Player[]) => ps.reduce((s, p) => s + playerAverage(p), 0) / Math.max(1, ps.length);

/** Sube cada estadística `d` (con decimales, entre 1 y 10). */
function shifted(p: Player, d: number): Player {
  const attributes = { ...p.attributes };
  for (const k of ATTR_KEYS as AttrKey[]) attributes[k] = clampStat(Math.round((attributes[k] + d) * 10) / 10);
  return { ...p, attributes };
}

/**
 * Plantillas de 2ª y 1ª con la media de su categoría: cada equipo, según su puesto en la clasificación (aiLevel). Se
 * sube todo por igual, así que cada jugador conserva sus puntos fuertes.
 */
export function liftDivision(pack: Pack, div: 1 | 2 | 3): Pack {
  if (div === 3) return pack;
  const [lo, hi] = DIVISION_AVG[div];
  const levels = pack.teams.map((t) => t.aiLevel).filter((v): v is number => v != null);
  const min = Math.min(...levels), max = Math.max(...levels);
  const target = new Map<string, number>();
  for (const t of pack.teams) {
    if (t.aiLevel == null) continue;
    const k = max > min ? (t.aiLevel - min) / (max - min) : 1;
    target.set(t.teamId, lo + (hi - lo) * k);
  }
  const byTeam = new Map<string, Player[]>();
  for (const p of pack.roster) byTeam.set(p.teamId, [...(byTeam.get(p.teamId) ?? []), p]);
  const lifted = new Map<string, Player>();
  for (const [id, ps] of byTeam) {
    const want = target.get(id);
    if (want == null) continue;
    let cur = ps;
    // dos pasadas: lo que no cabe en los que ya tienen un 10 se reparte en la segunda
    for (let i = 0; i < 2; i++) {
      const d = want - squadAvg(cur);
      if (Math.abs(d) < 0.02) break;
      cur = cur.map((p) => shifted(p, d));
    }
    cur.forEach((p) => lifted.set(p.id, p));
  }
  return { ...pack, roster: pack.roster.map((p) => lifted.get(p.id) ?? p) };
}

/** Techo de las selecciones: por debajo del Gorilas All Star (13), que es el mejor equipo del juego. */
export const NATION_MAX = 12.5;

/** Nivel oculto de una selección según su nivel de ranking (5,3 la más floja, 9,4 la mejor): de 11 a 12,5. */
export const nationHidden = (level: number) => Math.max(11, Math.min(NATION_MAX, 11 + ((level - 5.3) / (9.4 - 5.3)) * (NATION_MAX - 11)));

/** Nivel de ranking de España entre las selecciones (Rugby Europe): el de la final de la campaña. */
export const SPAIN_RANK = 6.8;
