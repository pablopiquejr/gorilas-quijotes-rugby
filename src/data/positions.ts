import type { Lineup, Player } from './types';

export const POSITIONS: string[] = [
  'Pilier Izquierdo', 'Talonador', 'Pilier Derecho', 'Segunda Línea', 'Segunda Línea',
  'Flanker Abierto', 'Flanker Ciego', 'Número 8', 'Medio Melé', 'Apertura',
  'Ala Izquierdo', 'Primer Centro', 'Segundo Centro', 'Ala Derecho', 'Zaguero',
];
export const UNIQUE_POSITIONS = [...new Set(POSITIONS)];
export const POS_SHORT = ['PI', 'TA', 'PD', '2L', '2L', 'FA', 'FC', 'N8', 'MM', 'AP', 'AI', 'C1', 'C2', 'AD', 'ZA'];

export function posNumberOf(name: string): number {
  const i = POSITIONS.indexOf(name);
  return i >= 0 ? i + 1 : 0;
}

export function playerAverage(p: Player): number {
  const a = p.attributes;
  const v = Object.values(a);
  return v.reduce((s, x) => s + x, 0) / v.length;
}

export function displayName(p: Player): string {
  if (p.nickname && p.nickname !== '-') return p.nickname;
  const parts = p.name.split(' ');
  return parts.length > 1 ? parts[0] + ' ' + parts[1][0] + '.' : p.name;
}

export function shortName(p: Player): string {
  if (p.nickname && p.nickname !== '-') return p.nickname;
  const parts = p.name.split(' ');
  return parts.length > 1 ? parts[1] : parts[0];
}

/** Rating de un jugador para una posición (1..15). */
export function positionFit(p: Player, posIdx: number): number {
  const name = POSITIONS[posIdx];
  if (p.preferredPositions.includes(name)) return 3;
  if (p.playablePositions.includes(name)) return 2;
  return 0;
}

const KEY_ATTRS: Record<number, (keyof Player['attributes'])[]> = {
  0: ['scrum', 'strength'], 1: ['lineout', 'scrum'], 2: ['scrum', 'strength'], 3: ['lineout', 'strength'], 4: ['lineout', 'strength'],
  5: ['tackling', 'speed'], 6: ['tackling', 'strength'], 7: ['strength', 'tackling'], 8: ['passing', 'speed'], 9: ['passing', 'kicking'],
  10: ['speed', 'catching'], 11: ['strength', 'passing'], 12: ['speed', 'tackling'], 13: ['speed', 'catching'], 14: ['catching', 'kicking'],
};

/** Zona de cada puesto (índice 0..14): primera línea, segundas, terceras, medios, centros, back three. */
const ZONE = [0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 5, 4, 4, 5, 5];
const zoneOf = (name: string) => { const i = POSITIONS.indexOf(name); return i >= 0 ? ZONE[i] : -1; };

/**
 * Lo acorde que es un jugador para un puesto: favorito > jugable > misma zona > misma línea,
 * y dentro de cada grupo, sus estadísticas clave para ese puesto.
 */
export function positionSuitability(p: Player, posIdx: number): number {
  const fit = positionFit(p, posIdx);
  const zone = ZONE[posIdx];
  const zones = [...p.preferredPositions, ...p.playablePositions].map(zoneOf);
  const sameZone = zones.includes(zone) ? 1 : 0;
  const sameLine = (posIdx <= 7) === (p.line === 'FORWARD') ? 1 : 0;
  const keys = KEY_ATTRS[posIdx];
  const k = keys.reduce((t, a) => t + p.attributes[a], 0) / keys.length;
  return fit * 1000 + sameZone * 300 + sameLine * 150 + k * 10 + playerAverage(p);
}

function score(p: Player, posIdx: number): number {
  const fit = positionFit(p, posIdx);
  const keys = KEY_ATTRS[posIdx];
  const k = keys.reduce((s, a) => s + p.attributes[a], 0) / keys.length;
  return fit * 100 + k * 3 + playerAverage(p);
}

/** Generador automático de alineación: prioriza posiciones favoritas, luego jugables. */
export function autoLineup(players: Player[]): Lineup {
  const starters: (string | null)[] = new Array(15).fill(null);
  const used = new Set<string>();
  for (const tier of [3, 2, 0]) {
    // Ordena posiciones por escasez de candidatos del tier
    const order = [...Array(15).keys()]
      .filter((i) => starters[i] === null)
      .map((i) => ({ i, n: players.filter((p) => !used.has(p.id) && positionFit(p, i) >= tier).length }))
      .sort((a, b) => a.n - b.n);
    for (const { i } of order) {
      if (starters[i] !== null) continue;
      const cand = players
        .filter((p) => !used.has(p.id) && positionFit(p, i) >= tier)
        .sort((a, b) => score(b, i) - score(a, i))[0];
      if (cand) { starters[i] = cand.id; used.add(cand.id); }
    }
  }
  const rest = players.filter((p) => !used.has(p.id)).sort((a, b) => playerAverage(b) - playerAverage(a));
  // Banquillo: 3 primera línea + 2 delanteros + 3 tres cuartos si es posible
  const bench: string[] = [];
  const take = (pred: (p: Player) => boolean, n: number) => {
    for (const p of rest) { if (n <= 0) break; if (!bench.includes(p.id) && pred(p)) { bench.push(p.id); n--; } }
  };
  take((p) => p.preferredPositions.some((x) => ['Pilier Izquierdo', 'Talonador', 'Pilier Derecho'].includes(x)), 3);
  take((p) => p.line === 'FORWARD', 2);
  take((p) => p.line === 'BACK', 3);
  take(() => true, 8 - bench.length);
  const kicker = bestKicker(players.filter((p) => starters.includes(p.id)));
  return { starters, bench, kicker };
}

export function bestKicker(players: Player[]): string | null {
  const s = [...players].sort((a, b) => b.attributes.kicking - a.attributes.kicking || playerAverage(b) - playerAverage(a));
  return s[0]?.id ?? null;
}
