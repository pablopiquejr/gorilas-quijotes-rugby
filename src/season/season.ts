import type { Fixture, MatchResult, Pack, Player, SeasonSave, Settings, StandingRow, Team } from '../data/types';
import { autoLineup, playerAverage } from '../data/positions';
import { mulberry32, hashStr } from '../game/rng';

export const DIFF_OFFSET: Record<Settings['difficulty'], number> = { facil: -1.5, normal: 0, dificil: 1.5 };

/** Nivel de un equipo en escala 1..10. Los equipos controlados por el usuario se calculan por su plantilla. */
export function teamLevel(pack: Pack, teamId: string, settings?: Settings): number {
  const t = pack.teams.find((x) => x.teamId === teamId);
  if (t && t.aiLevel != null && !isControlled(pack, teamId)) {
    return Math.max(1, Math.min(10, t.aiLevel + (settings ? DIFF_OFFSET[settings.difficulty] : 0)));
  }
  const players = pack.roster.filter((p) => p.teamId === teamId);
  if (!players.length) return 5;
  const l = autoLineup(players);
  const xv = l.starters.map((id) => players.find((p) => p.id === id)).filter(Boolean) as Player[];
  return xv.reduce((s, p) => s + playerAverage(p), 0) / Math.max(1, xv.length);
}

export function isControlled(pack: Pack, teamId: string, save?: SeasonSave | null): boolean {
  if (save) return save.controlledTeamId === teamId;
  return pack.meta.controlledTeamId === teamId;
}

function poisson(lambda: number, rnd: () => number): number {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > L && k < 40);
  return k - 1;
}

/** Simulación rápida de un partido a partir de los niveles. Determinista según la semilla. */
export function simulateScore(levelHome: number, levelAway: number, seed: number): MatchResult {
  const rnd = mulberry32(seed);
  const diff = levelHome - levelAway + 0.4; // ventaja de campo
  const lh = Math.max(0.3, 3.0 * Math.exp(diff * 0.27));
  const la = Math.max(0.3, 3.0 * Math.exp(-diff * 0.27));
  const th = poisson(lh, rnd), ta = poisson(la, rnd);
  const conv = (tries: number, lvl: number) => { let c = 0; for (let i = 0; i < tries; i++) if (rnd() < 0.35 + lvl * 0.04) c++; return c; };
  const pens = (lvl: number) => poisson(0.4 + lvl * 0.06, rnd);
  const homeScore = th * 5 + conv(th, levelHome) * 2 + pens(levelHome) * 3;
  const awayScore = ta * 5 + conv(ta, levelAway) * 2 + pens(levelAway) * 3;
  return { homeScore, awayScore, homeTries: th, awayTries: ta, simulated: true };
}

export function fixturesWithResults(pack: Pack, save: SeasonSave): Fixture[] {
  return pack.schedule.map((f) => {
    const r = save.fixtures[f.id];
    return r ? { ...f, played: true, result: r } : { ...f, played: false, result: null };
  });
}

/** Clasificación: 4 victoria, 2 empate, +1 bonus ofensivo (4+ ensayos), +1 bonus defensivo (perder por 7 o menos). */
export function standings(pack: Pack, save: SeasonSave): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const t of pack.teams) rows.set(t.teamId, { teamId: t.teamId, J: 0, G: 0, E: 0, P: 0, TF: 0, TC: 0, EF: 0, EC: 0, BO: 0, BD: 0, PTS: 0 });
  for (const f of fixturesWithResults(pack, save)) {
    if (f.bye || !f.result || !f.awayTeamId) continue;
    const h = rows.get(f.homeTeamId), a = rows.get(f.awayTeamId);
    if (!h || !a) continue;
    const r = f.result;
    apply(h, r.homeScore, r.awayScore, r.homeTries, r.awayTries);
    apply(a, r.awayScore, r.homeScore, r.awayTries, r.homeTries);
  }
  return [...rows.values()].sort((x, y) => y.PTS - x.PTS || (y.TF - y.TC) - (x.TF - x.TC) || y.TF - x.TF);
}
function apply(row: StandingRow, pf: number, pa: number, tf: number, ta: number) {
  row.J++; row.TF += pf; row.TC += pa; row.EF += tf; row.EC += ta;
  if (pf > pa) { row.G++; row.PTS += 4; } else if (pf === pa) { row.E++; row.PTS += 2; } else { row.P++; if (pa - pf <= 7) { row.BD++; row.PTS += 1; } }
  if (tf >= 4) { row.BO++; row.PTS += 1; }
}

export function nextFixture(pack: Pack, save: SeasonSave): Fixture | null {
  const mine = pack.schedule
    .filter((f) => !save.fixtures[f.id] && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId))
    .sort((a, b) => a.round - b.round);
  return mine[0] ?? null;
}

export function currentRound(pack: Pack, save: SeasonSave): number {
  const n = nextFixture(pack, save);
  if (n) return n.round;
  return Math.max(...pack.schedule.map((f) => f.round)) + 1;
}

/** Registra el resultado de un partido del usuario y simula el resto de partidos de esa jornada (y descansos previos). */
export function recordAndAdvance(pack: Pack, save: SeasonSave, fixtureId: string, result: MatchResult, settings: Settings) {
  save.fixtures[fixtureId] = result;
  const fx = pack.schedule.find((f) => f.id === fixtureId)!;
  simulateRoundsUpTo(pack, save, fx.round, settings);
}

export function simulateRoundsUpTo(pack: Pack, save: SeasonSave, round: number, settings: Settings) {
  for (const f of pack.schedule) {
    if (f.round > round || f.bye || !f.awayTeamId || save.fixtures[f.id]) continue;
    if (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId) continue;
    const seed = hashStr(save.createdAt + f.id);
    save.fixtures[f.id] = simulateScore(teamLevel(pack, f.homeTeamId, settings), teamLevel(pack, f.awayTeamId, settings), seed);
  }
}

/** Si al usuario le toca descansar en la siguiente jornada, avanza simulándola. */
export function skipByeRounds(pack: Pack, save: SeasonSave, settings: Settings) {
  const maxRound = Math.max(...pack.schedule.map((f) => f.round));
  for (let r = 1; r <= maxRound; r++) {
    const mine = pack.schedule.find((f) => f.round === r && !f.bye && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId));
    const pending = mine && !save.fixtures[mine.id];
    if (pending) return;
    simulateRoundsUpTo(pack, save, r, settings);
  }
}

export function seasonFinished(pack: Pack, save: SeasonSave): boolean {
  return !nextFixture(pack, save);
}

export function teamById(pack: Pack, id: string | null | undefined): Team | undefined {
  return pack.teams.find((t) => t.teamId === id);
}

export function teamLabel(t: Team | undefined): string {
  return t ? t.leagueName || t.name : '—';
}

export function formatDate(d: string, time?: string | null): string {
  const [y, m, dd] = d.split('-');
  return `${dd}/${m}/${y}${time ? ' ' + time : ''}`;
}

export function seedFor(...parts: (string | number)[]): number {
  return hashStr(parts.join('|'));
}

/**
 * Ventana para cambiar estadísticas: sólo al inicio de temporada (ningún partido propio jugado)
 * o en Navidad (tras el último partido antes del 25 de diciembre; si el calendario no pasa por Navidad, a mitad).
 */
export function statsWindow(pack: Pack, save: SeasonSave): { open: boolean; label: string; nextAt: string; until: string } {
  const mine = pack.schedule
    .filter((f) => !f.bye && f.awayTeamId && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const played = mine.filter((f) => save.fixtures[f.id]);
  // Navidad de la temporada: 25 de diciembre entre el primer y el último partido
  const first = mine[0]?.date || '', last = mine[mine.length - 1]?.date || '';
  const y0 = Number(first.slice(0, 4));
  const xmas = [y0, y0 + 1].map((y) => `${y}-12-25`).find((d) => first < d && d < last) || null;
  const before = xmas ? mine.filter((f) => (f.date || '') < xmas) : [];
  const hasXmas = !!xmas && before.length > 0 && before.length < mine.length;
  const midCount = hasXmas ? before.length : Math.floor(mine.length / 2);
  const midName = hasXmas ? 'Navidad' : 'mitad de temporada';
  if (played.length === 0) return { open: true, label: 'Inicio de temporada', nextAt: '', until: midName };
  const midOpen = hasXmas
    ? before.every((f) => save.fixtures[f.id]) && played.length === before.length
    : played.length === midCount;
  if (midOpen) return { open: true, label: hasXmas ? 'Navidad' : 'Mitad de temporada', nextAt: '', until: 'el inicio de la próxima temporada' };
  return {
    open: false, label: '', until: '',
    nextAt: played.length < midCount ? `${midName} (tras el partido ${midCount} de ${mine.length})` : 'el inicio de la próxima temporada',
  };
}
