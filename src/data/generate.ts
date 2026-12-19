import type { AttrKey, Fixture, Player, Team } from './types';
import { ATTR_KEYS } from './types';
import { POSITIONS } from './positions';
import { mulberry32, hashStr } from '../game/rng';

const FIRST = ['Álvaro', 'Diego', 'Javier', 'Pablo', 'Sergio', 'Daniel', 'Adrián', 'Hugo', 'Mario', 'Rubén', 'Iván', 'Marcos', 'Jorge', 'Raúl', 'Víctor', 'Nacho', 'Óscar', 'Luis', 'Carlos', 'Andrés', 'Miguel', 'Íñigo', 'Gonzalo', 'Tomás', 'Bruno', 'Alberto', 'Fernando', 'Manu', 'Héctor', 'Samuel'];
const LAST = ['García', 'Martín', 'López', 'Sánchez', 'Gómez', 'Ruiz', 'Díaz', 'Moreno', 'Muñoz', 'Álvarez', 'Romero', 'Navarro', 'Torres', 'Domínguez', 'Gil', 'Vázquez', 'Serrano', 'Ramos', 'Blanco', 'Molina', 'Castro', 'Ortega', 'Delgado', 'Rubio', 'Marín', 'Iglesias', 'Medina', 'Garrido', 'Cortés', 'Santos'];
const PROFILE: Record<string, Partial<Record<AttrKey, number>>> = {
  FRONT: { speed: -1.6, passing: -1, tackling: 0.8, kicking: -2.5, catching: -0.8, scrum: 2, lineout: 0.5, strength: 2 },
  LOCK: { speed: -1, passing: -0.6, tackling: 0.8, kicking: -2.2, catching: 0.4, scrum: 1.5, lineout: 2.2, strength: 1.6 },
  LOOSE: { speed: 0.3, tackling: 1.8, kicking: -1.6, catching: 0.3, scrum: 1, lineout: 0.8, strength: 1 },
  HALF: { speed: 0.8, passing: 2, tackling: -0.4, kicking: 1.2, catching: 0.8, scrum: -2.2, lineout: -2.2, strength: -1.2 },
  CENTRE: { speed: 0.8, passing: 0.8, tackling: 0.8, catching: 0.6, scrum: -2, lineout: -2, strength: 0.6 },
  BACK3: { speed: 1.8, passing: 0.2, tackling: -0.3, kicking: 0.8, catching: 1.5, scrum: -2.5, lineout: -2, strength: -0.5 },
};
const group = (n: number) => (n <= 3 ? 'FRONT' : n <= 5 ? 'LOCK' : n <= 8 ? 'LOOSE' : n <= 10 ? 'HALF' : n === 12 || n === 13 ? 'CENTRE' : 'BACK3');
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Genera una plantilla ficticia de 23 jugadores calibrada al nivel de IA. */
export function generateRoster(team: Team, level: number): Player[] {
  const rnd = mulberry32(hashStr(team.teamId + ':' + level + ':' + team.name));
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 1, 2, 3, 4, 6, 9, 10, 12];
  return nums.map((n, i) => {
    const g = group(n);
    const attributes = {} as Record<AttrKey, number>;
    for (const a of ATTR_KEYS) attributes[a] = clamp(Math.round(2.6 + level * 0.58 + (PROFILE[g][a] || 0) + (rnd() * 2 - 1)), 1, 10);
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
