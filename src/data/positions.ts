import { ATTR_KEYS, type AttrKey, type Lineup, type Player } from './types';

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

/** Tope de cualquier estadística y, por tanto, de cualquier media: 10. */
export const MAX_STAT = 10;
export const clampStat = (v: number) => Math.max(1, Math.min(MAX_STAT, v));

/** Jugador con todas sus estadísticas entre 1 y 10, venga de donde venga (plantilla editada, archivo importado…). */
export function capPlayer(p: Player): Player {
  const stat = (k: AttrKey) => { const v = Number(p.attributes?.[k] ?? 5); return clampStat(Number.isFinite(v) ? v : 5); };
  return { ...p, attributes: Object.fromEntries(ATTR_KEYS.map((k) => [k, stat(k)])) as Record<AttrKey, number> };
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

/** Afinidad con el puesto: favorito > jugable > misma zona > misma línea; la otra línea, muy penalizada. */
function affinity(p: Player, posIdx: number): number {
  const fit = positionFit(p, posIdx);
  if (fit === 3) return 3.2;
  if (fit === 2) return 2.0;
  const zones = [...p.preferredPositions, ...p.playablePositions].map(zoneOf);
  if (zones.includes(ZONE[posIdx])) return 0.6;
  return (posIdx <= 7) === (p.line === 'FORWARD') ? 0 : -4;
}

/** Valor de un jugador en un puesto: afinidad + media + sus estadísticas clave para ese puesto. */
export function slotScore(p: Player, posIdx: number): number {
  const keys = KEY_ATTRS[posIdx];
  const k = keys.reduce((s, a) => s + p.attributes[a], 0) / keys.length;
  return affinity(p, posIdx) + playerAverage(p) + k * 0.35;
}

/**
 * Asignación óptima (algoritmo húngaro, filas = puestos, columnas = jugadores, filas <= columnas):
 * minimiza el coste total. Devuelve, para cada fila, la columna asignada (índices desde 0).
 */
function hungarian(cost: number[][]): number[] {
  const n = cost.length, m = cost[0].length;
  const INF = 1e18;
  const u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(m + 1).fill(INF);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const ans = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) ans[p[j] - 1] = j - 1;
  return ans;
}

/**
 * Alineación automática: el mejor XV posible repartiendo los puestos a la vez (no uno a uno),
 * por afinidad con el puesto, media y estadísticas clave. `bonus` suma o resta a cada jugador
 * (p. ej. la frescura en la temporada).
 */
export function autoLineup(players: Player[], bonus: (p: Player) => number = () => 0): Lineup {
  const starters: (string | null)[] = new Array(15).fill(null);
  if (players.length) {
    const cols = Math.max(players.length, 15);
    const b = players.map(bonus);
    const cost = [...Array(15).keys()].map((i) =>
      [...Array(cols).keys()].map((j) => (j < players.length ? -(slotScore(players[j], i) + b[j]) : 1000)));
    hungarian(cost).forEach((j, i) => { if (j >= 0 && j < players.length) starters[i] = players[j].id; });
  }
  const used = new Set(starters.filter(Boolean) as string[]);
  const val = new Map(players.map((p) => [p.id, playerAverage(p) + bonus(p)]));
  const rest = players.filter((p) => !used.has(p.id)).sort((a, b) => val.get(b.id)! - val.get(a.id)!);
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
