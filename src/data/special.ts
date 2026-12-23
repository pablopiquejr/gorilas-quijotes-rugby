import { ATTR_KEYS, type AttrKey, type Player, type Team } from './types';
import { MAX_STAT, POSITIONS, UNIQUE_POSITIONS } from './positions';
import { HIDDEN_MAX } from '../season/strength';

/**
 * Los dos equipos especiales del partido rápido, montados a partir de la plantilla del club:
 *  - Gorilas All Star: todos los Gorilas con un 10 en todo (por detrás, 13: el mejor equipo del juego, por encima de
 *    cualquier selección) y capaces de jugar en cualquier puesto.
 *  - Los Pollos: Pollo en los veintitrés puestos, con sus estadísticas originales (también son el rival del tutorial).
 */
const CLUB_ID = 'GQJ', ALL_STAR_ID = 'ALL', POLLOS_ID = 'POL';

/** Equipos de la casa: llaman a las jugadas por su nombre del club, los lleva Emma y celebran con los colores de los Gorilas. */
export const isHouse = (teamId: string) => teamId === CLUB_ID || teamId === ALL_STAR_ID || teamId === POLLOS_ID;

const HOME = { city: 'Yuncos', stadium: 'Ceferino Toribio de Yuncos', isPlayerControlled: false, aiLevel: null };

export const ALL_STAR_TEAM: Team = {
  ...HOME, teamId: ALL_STAR_ID, name: 'Gorilas Quijotes All Star', shortName: 'Gorilas All Star', logo: 'GAS.png',
  colors: { primary: '#E8B923', secondary: '#1A1A1A', shorts: '#1A1A1A', awayPrimary: '#1A1A1A', awaySecondary: '#E8B923', awayShorts: '#1A1A1A' },
};

export const POLLOS_TEAM: Team = {
  ...HOME, teamId: POLLOS_ID, name: 'Los Pollos', shortName: 'Pollos', logo: 'POL.png',
  colors: { primary: '#FFC72C', secondary: '#D7263D', shorts: '#FFFFFF', awayPrimary: '#D7263D', awaySecondary: '#FFC72C', awayShorts: '#FFFFFF' },
};

/** Todos los puestos menos los que ya son los suyos. */
const theRest = (own: string[]) => UNIQUE_POSITIONS.filter((p) => !own.includes(p));

/**
 * La plantilla de los Gorilas con un 10 en cada estadística (lo que se ve) y un 13 por detrás (con lo que juegan: cada
 * uno es el mejor jugador del mundo en todo). Conservan su puesto favorito y pueden jugar en todos los demás.
 */
export function allStarSquad(gorilas: Player[]): Player[] {
  const all = (v: number) => Object.fromEntries(ATTR_KEYS.map((k) => [k, v])) as Record<AttrKey, number>;
  return gorilas.map((p) => ({
    ...p, id: 'gas-' + p.id, teamId: ALL_STAR_ID, attributes: all(MAX_STAT), hiddenAttributes: all(HIDDEN_MAX),
    playablePositions: theRest(p.preferredPositions),
  }));
}

/** Puestos de los ocho Pollos del banquillo. */
const POLLO_BENCH = [2, 1, 3, 5, 8, 9, 10, 13];

/** Veintitrés Pollos: uno por puesto y ocho en el banquillo, todos con las estadísticas y el aspecto de Pollo. */
export function pollosSquad(pollo: Player): Player[] {
  return [...POSITIONS.map((_, i) => i + 1), ...POLLO_BENCH].map((n, i) => {
    const pos = POSITIONS[n - 1];
    return {
      ...pollo, id: `pol-${String(i + 1).padStart(2, '0')}`, teamId: POLLOS_ID, dorsal: i + 1, name: 'Pollo', nickname: 'Pollo',
      position: pos, preferredPositions: [pos], playablePositions: theRest([pos]), line: n <= 8 ? 'FORWARD' : 'BACK',
      attributes: { ...pollo.attributes }, specialRole: '', bio: '',
    };
  });
}
