import type { AttrKey, Fixture, Player, Team } from './types';
import { ATTR_KEYS } from './types';
import { POSITIONS } from './positions';
import { mulberry32, hashStr } from '../game/rng';

const FIRST = ['Álvaro', 'Diego', 'Javier', 'Pablo', 'Sergio', 'Daniel', 'Adrián', 'Hugo', 'Mario', 'Rubén', 'Iván', 'Marcos', 'Jorge', 'Raúl', 'Víctor', 'Nacho', 'Óscar', 'Luis', 'Carlos', 'Andrés', 'Miguel', 'Íñigo', 'Gonzalo', 'Tomás', 'Bruno', 'Alberto', 'Fernando', 'Manu', 'Héctor', 'Samuel'];
const LAST = ['García', 'Martín', 'López', 'Sánchez', 'Gómez', 'Ruiz', 'Díaz', 'Moreno', 'Muñoz', 'Álvarez', 'Romero', 'Navarro', 'Torres', 'Domínguez', 'Gil', 'Vázquez', 'Serrano', 'Ramos', 'Blanco', 'Molina', 'Castro', 'Ortega', 'Delgado', 'Rubio', 'Marín', 'Iglesias', 'Medina', 'Garrido', 'Cortés', 'Santos'];
/** Plantilla por puesto (misma que scripts/build-data.mjs): media 6,5-7, puntos fuertes según el puesto. */
const TEMPLATE: Record<string, Record<AttrKey, number>> = {
  FRONT: { speed: 4.5, passing: 5.5, tackling: 7.5, stamina: 7, kicking: 3.5, catching: 6, scrum: 9, lineout: 8, strength: 9 },
  LOCK: { speed: 5.5, passing: 6, tackling: 7.5, stamina: 7, kicking: 4, catching: 7, scrum: 8, lineout: 9, strength: 8.5 },
  LOOSE: { speed: 7, passing: 6.5, tackling: 8.3, stamina: 7.8, kicking: 4.5, catching: 7, scrum: 7, lineout: 7, strength: 7.5 },
  HALF: { speed: 7.5, passing: 8.5, tackling: 6, stamina: 8, kicking: 8, catching: 8, scrum: 4, lineout: 4, strength: 5 },
  CENTRE: { speed: 8, passing: 7.5, tackling: 7.5, stamina: 7.5, kicking: 7, catching: 7.5, scrum: 4, lineout: 4, strength: 6.5 },
  BACK3: { speed: 8.5, passing: 7, tackling: 6, stamina: 7.5, kicking: 7.5, catching: 8, scrum: 3.5, lineout: 4, strength: 5.5 },
};

function shapeAttrs(g: string, dev: Partial<Record<AttrKey, number>>, targetMean: number): Record<AttrKey, number> {
  const T = TEMPLATE[g];
  const raw = {} as Record<AttrKey, number>;
  for (const a of ATTR_KEYS) raw[a] = T[a] + (dev[a] || 0);
  const mean = ATTR_KEYS.reduce((t, a) => t + raw[a], 0) / ATTR_KEYS.length;
  const cap = (a: AttrKey) => Math.min(10, Math.round(T[a] + 1 + Math.max(0, dev[a] || 0)));
  const out = {} as Record<AttrKey, number>;
  for (const a of ATTR_KEYS) out[a] = clamp(Math.round(raw[a] + targetMean - mean), 1, cap(a));
  for (let guard = 0; guard < 30; guard++) {
    const m = ATTR_KEYS.reduce((t, a) => t + out[a], 0) / ATTR_KEYS.length;
    if (m > 7.0) { const a = ATTR_KEYS.filter((k) => out[k] > 1).sort((x, y) => (out[y] - T[y]) - (out[x] - T[x]))[0]; out[a]--; }
    else if (m < 6.5) {
      const a = ATTR_KEYS.filter((k) => out[k] < cap(k)).sort((x, y) => (out[x] - T[x]) - (out[y] - T[y]))[0];
      if (!a) break;
      out[a]++;
    } else break;
  }
  return out;
}
const group = (n: number) => (n <= 3 ? 'FRONT' : n <= 5 ? 'LOCK' : n <= 8 ? 'LOOSE' : n <= 10 ? 'HALF' : n === 12 || n === 13 ? 'CENTRE' : 'BACK3');
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Genera una plantilla ficticia de 23 jugadores calibrada al nivel de IA. */
export function generateRoster(team: Team, level: number): Player[] {
  const rnd = mulberry32(hashStr(team.teamId + ':' + level + ':' + team.name));
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 1, 2, 3, 4, 6, 9, 10, 12];
  return nums.map((n, i) => {
    const g = group(n);
    const target = clamp(6.2 + level * 0.08 + (rnd() * 0.3 - 0.15), 6.5, 7.0);
    const dev: Partial<Record<AttrKey, number>> = {};
    for (const a of ATTR_KEYS) dev[a] = (rnd() * 2 - 1) * 0.9;
    if (rnd() < 0.3) { const k = pick([...ATTR_KEYS]); dev[k] = (dev[k] || 0) + 1.6; }
    const attributes = shapeAttrs(g, dev, target);
    return {
      id: `${team.teamId.toLowerCase()}-${String(i + 1).padStart(2, '0')}`,
      teamId: team.teamId, dorsal: i < 15 ? n : 16 + (i - 15), name: `${pick(FIRST)} ${pick(LAST)}`, nickname: '',
      position: POSITIONS[n - 1], preferredPositions: [POSITIONS[n - 1]], playablePositions: [],
      line: n <= 8 ? 'FORWARD' : 'BACK', attributes,
      appearance: {
        height: g === 'LOCK' ? 'tall' : pick(['short', 'medium', 'medium', 'tall'] as const),
        build: g === 'FRONT' || g === 'LOCK' ? 'heavy' : pick(['slim', 'heavy', 'slim'] as const),
        skinTone: pick(['fair', 'light', 'light', 'light-medium', 'medium', 'tan', 'dark'] as const),
        hair: { style: pick(['short', 'fringe', 'buzz', 'bald', 'curly', 'long', 'mullet'] as const), color: pick(['black', 'dark-brown', 'brown', 'blond', 'gray'] as const) },
        facialHair: { style: pick(['none', 'none', 'stubble', 'beard', 'goatee'] as const), color: 'black' },
        eyes: 'dark',
      },
      specialRole: '', bio: '', traits: [],
    } as Player;
  });
}

/** Calendario de liga a una vuelta (round robin). */
export function roundRobinSchedule(teams: Team[], startDate: string, daysBetween = 7): Fixture[] {
  const ids: (string | null)[] = teams.map((t) => t.teamId);
  if (ids.length % 2) ids.push(null);
  const n = ids.length;
  const out: Fixture[] = [];
  const d0 = new Date(startDate + 'T12:00:00Z').getTime();
  const list = [...ids];
  for (let r = 0; r < n - 1; r++) {
    const date = new Date(d0 + r * daysBetween * 86400000).toISOString().slice(0, 10);
    let mi = 0;
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a && b) {
        const [h, w] = r % 2 === 0 ? [a, b] : [b, a];
        const home = teams.find((t) => t.teamId === h)!;
        out.push({ id: `r${r + 1}-m${++mi}`, round: r + 1, date, time: '16:00', homeTeamId: h, awayTeamId: w, venue: home.stadium, played: false, result: null });
      } else {
        const bye = (a || b)!;
        out.push({ id: `r${r + 1}-bye-${bye}`, round: r + 1, date, time: null, homeTeamId: bye, awayTeamId: null, venue: null, played: false, result: null, bye: true });
      }
    }
    list.splice(1, 0, list.pop()!);
  }
  return out;
}

export function blankPlayer(teamId: string): Player {
  return {
    id: `${teamId.toLowerCase()}-c${Date.now().toString(36)}`,
    teamId, dorsal: 16, name: 'Nuevo Jugador', nickname: '', position: 'Primer Centro', preferredPositions: ['Primer Centro'], playablePositions: [],
    line: 'BACK', attributes: { speed: 6, passing: 6, tackling: 6, stamina: 6, kicking: 5, catching: 6, scrum: 5, lineout: 5, strength: 6 },
    appearance: { height: 'medium', build: 'slim', skinTone: 'light', hair: { style: 'short', color: 'brown' }, facialHair: { style: 'none', color: 'brown' }, eyes: 'dark' },
    specialRole: '', bio: '', traits: [], custom: true,
  };
}
