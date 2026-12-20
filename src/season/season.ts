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

/** Ventaja de jugar en casa, en puntos de media. */
const HOME_ADV = 0.35;
/** Probabilidad mínima de que gane el de menos media, por grande que sea la diferencia. */
export const UPSET_MIN = 0.03;

/**
 * Probabilidades de un partido según la media de cada equipo (y la ventaja de campo): cuanta más
 * diferencia, más gana el favorito, pero el de menos media siempre tiene alguna opción.
 */
export function winChances(levelHome: number, levelAway: number): { home: number; draw: number; away: number } {
  const d = levelHome - levelAway + HOME_ADV;
  const draw = 0.045 * Math.exp(-Math.abs(d) / 1.6);
  const fav = Math.min(1 - UPSET_MIN, 1 / (1 + Math.exp(-0.75 * Math.abs(d))));
  const favWin = (1 - draw) * fav, dogWin = (1 - draw) * (1 - fav);
  return d >= 0 ? { home: favWin, draw, away: dogWin } : { home: dogWin, draw, away: favWin };
}

/**
 * Simulación de un partido a partir de la media de los equipos. Determinista según la semilla.
 * Primero se sortea el resultado con las probabilidades de winChances (puede haber sorpresa) y luego
 * se saca un marcador creíble: si gana el favorito, tanto más amplio cuanta más diferencia; si da la
 * sorpresa, un partido apretado.
 */
export function simulateScore(levelHome: number, levelAway: number, seed: number): MatchResult {
  const rnd = mulberry32(seed);
  const ch = winChances(levelHome, levelAway);
  const u = rnd();
  const outcome: 'H' | 'D' | 'A' = u < ch.home ? 'H' : u < ch.home + ch.draw ? 'D' : 'A';
  const d = levelHome - levelAway + HOME_ADV;
  // Si gana el de menos media, el marcador sale de un partido igualado (el favorito tuvo un mal día)
  const upset = (outcome === 'H' && d < 0) || (outcome === 'A' && d > 0);
  const k = outcome === 'D' ? 0.06 : upset ? 0.05 : 0.22;
  const lh = Math.min(12, Math.max(0.3, 3.0 * Math.exp(d * k)));
  const la = Math.min(12, Math.max(0.3, 3.0 * Math.exp(-d * k)));
  const side = (lam: number, lvl: number) => {
    const tries = poisson(lam, rnd);
    let conv = 0;
    for (let i = 0; i < tries; i++) if (rnd() < 0.35 + lvl * 0.04) conv++;
    const pens = poisson(0.4 + lvl * 0.06, rnd);
    return { tries, pts: tries * 5 + conv * 2 + pens * 3 };
  };
  let h = side(lh, levelHome), a = side(la, levelAway);
  const ok = () => (outcome === 'H' ? h.pts > a.pts : outcome === 'A' ? a.pts > h.pts : h.pts === a.pts);
  for (let i = 0; i < 80 && !ok(); i++) {
    h = side(lh, levelHome);
    a = side(la, levelAway);
  }
  if (!ok()) {
    if (outcome === 'D') a = { ...h };
    else {
      // último recurso: el que tiene que ganar suma ensayos transformados hasta pasar por delante
      const w = outcome === 'H' ? h : a, l = outcome === 'H' ? a : h;
      while (w.pts <= l.pts) { w.tries++; w.pts += 7; }
    }
  }
  return { homeScore: h.pts, awayScore: a.pts, homeTries: h.tries, awayTries: a.tries, simulated: true };
}

/** Calendario completo: el del pack, la 2ª fase (si ya se ha generado) y el partido especial de la campaña. */
export function allFixtures(pack: Pack, save: SeasonSave): Fixture[] {
  const sp = save.campaign?.special;
  if (!save.phase2 && !sp) return pack.schedule;
  return [...pack.schedule, ...(save.phase2 ?? []), ...(sp ? [sp] : [])];
}

export function fixturesWithResults(pack: Pack, save: SeasonSave): Fixture[] {
  return allFixtures(pack, save).map((f) => {
    const r = save.fixtures[f.id];
    return r ? { ...f, played: true, result: r } : { ...f, played: false, result: null };
  });
}

/** Clasificación: 4 victoria, 2 empate, +1 bonus ofensivo (4+ ensayos), +1 bonus defensivo (perder por 7 o menos). */
export interface TableKey { stage?: Fixture['stage']; group?: string; label: string }

/** Tablas disponibles: en la liga madrileña, 1ª fase A y B y (si existe) los grupos de la 2ª fase. */
export function tableKeys(pack: Pack, save: SeasonSave): TableKey[] {
  if (!pack.meta.format) return [{ label: pack.meta.competition || 'Clasificación' }];
  const keys: TableKey[] = [{ stage: 'P1', group: 'A', label: '1ª fase · Grupo A' }, { stage: 'P1', group: 'B', label: '1ª fase · Grupo B' }];
  if (save.phase2) keys.unshift({ stage: 'ASC', group: 'ASC', label: 'Grupo Ascenso' }, { stage: 'PER', group: 'PER', label: 'Grupo Permanencia' });
  return keys;
}
/** Tabla en la que está ahora el equipo controlado. */
export function myTableKey(pack: Pack, save: SeasonSave): TableKey {
  const keys = tableKeys(pack, save);
  if (!pack.meta.format) return keys[0];
  const me = save.controlledTeamId;
  return keys.find((k) => allFixtures(pack, save).some((f) => f.stage === k.stage && f.group === k.group && (f.homeTeamId === me || f.awayTeamId === me))) || keys[0];
}

export function standings(pack: Pack, save: SeasonSave, key?: TableKey): StandingRow[] {
  const k = key ?? myTableKey(pack, save);
  const fx = fixturesWithResults(pack, save).filter((f) => !f.special && (!k.stage || f.stage === k.stage) && (!k.group || f.group === k.group));
  const ids = new Set<string>();
  if (k.stage) for (const f of fx) { ids.add(f.homeTeamId); if (f.awayTeamId) ids.add(f.awayTeamId); }
  else for (const t of pack.teams) if (!t.guest) ids.add(t.teamId);
  const rows = new Map<string, StandingRow>();
  for (const id of ids) rows.set(id, { teamId: id, J: 0, G: 0, E: 0, P: 0, TF: 0, TC: 0, EF: 0, EC: 0, BO: 0, BD: 0, PTS: 0 });
  for (const f of fx) {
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
  const mine = allFixtures(pack, save)
    .filter((f) => !f.bye && f.awayTeamId && !save.fixtures[f.id] && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId))
    .sort((a, b) => a.round - b.round);
  return mine[0] ?? null;
}

export function currentRound(pack: Pack, save: SeasonSave): number {
  const n = nextFixture(pack, save);
  if (n) return n.round;
  return Math.max(...allFixtures(pack, save).map((f) => f.round)) + 1;
}

/** Registra el resultado de un partido del usuario y simula el resto de partidos de esa jornada (y descansos previos). */
export function recordAndAdvance(pack: Pack, save: SeasonSave, fixtureId: string, result: MatchResult, settings: Settings) {
  save.fixtures[fixtureId] = result;
  const fx = allFixtures(pack, save).find((f) => f.id === fixtureId)!;
  simulateRoundsUpTo(pack, save, fx.round, settings);
  maybeStartPhase2(pack, save);
}

/**
 * Liga madrileña: al terminar la 1ª fase (Grupos A y B), los `promoteTop` primeros de cada grupo
 * pasan al Grupo Ascenso y el resto al Grupo Permanencia. Puntos a cero, una vuelta.
 */
export function maybeStartPhase2(pack: Pack, save: SeasonSave) {
  const fm = pack.meta.format;
  if (!fm || save.phase2) return;
  const p1 = pack.schedule.filter((f) => f.stage === 'P1' && !f.bye && f.awayTeamId);
  if (!p1.length || p1.some((f) => !save.fixtures[f.id])) return;
  const ta = standings(pack, save, { stage: 'P1', group: 'A', label: '' }).map((r) => r.teamId);
  const tb = standings(pack, save, { stage: 'P1', group: 'B', label: '' }).map((r) => r.teamId);
  const asc = [...ta.slice(0, fm.promoteTop), ...tb.slice(0, fm.promoteTop)];
  const per = [...ta.slice(fm.promoteTop), ...tb.slice(fm.promoteTop)];
  const base = Math.max(...pack.schedule.map((f) => f.round));
  const byId = new Map(pack.teams.map((t) => [t.teamId, t]));
  const out: Fixture[] = [];
  for (const [stage, ids] of [['ASC', asc], ['PER', per]] as const) {
    const list: (string | null)[] = [...ids];
    if (list.length % 2) list.push(null);
    const n = list.length;
    for (let r = 0; r < n - 1; r++) {
      const date = new Date(new Date(fm.phase2Start + 'T12:00:00Z').getTime() + r * fm.phase2Days * 86400000).toISOString().slice(0, 10);
      const round = base + r + 1;
      for (let i = 0; i < n / 2; i++) {
        const a = list[i], b = list[n - 1 - i];
        const [h, w] = r % 2 === 0 ? [a, b] : [b, a];
        const id = `${stage.toLowerCase()}-r${r + 1}-m${i + 1}`;
        if (h && w) out.push({ id, round, date, time: '16:00', homeTeamId: h, awayTeamId: w, venue: byId.get(h)?.stadium ?? null, played: false, result: null, stage, group: stage });
        else if (h || w) out.push({ id: id + '-bye', round, date, time: null, homeTeamId: (h || w)!, awayTeamId: null, venue: null, played: false, result: null, bye: true, stage, group: stage });
      }
      list.splice(1, 0, list.pop()!);
    }
  }
  save.phase2 = out;
}

export function simulateRoundsUpTo(pack: Pack, save: SeasonSave, round: number, settings: Settings) {
  for (const f of allFixtures(pack, save)) {
    if (f.round > round || f.bye || !f.awayTeamId || save.fixtures[f.id]) continue;
    if (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId) continue;
    const seed = hashStr(save.createdAt + f.id);
    save.fixtures[f.id] = simulateScore(teamLevel(pack, f.homeTeamId, settings), teamLevel(pack, f.awayTeamId, settings), seed);
  }
  maybeStartPhase2(pack, save);
}

/** Si al usuario le toca descansar en la siguiente jornada, avanza simulándola. */
export function skipByeRounds(pack: Pack, save: SeasonSave, settings: Settings) {
  maybeStartPhase2(pack, save);
  const maxRound = Math.max(...allFixtures(pack, save).map((f) => f.round));
  for (let r = 1; r <= maxRound; r++) {
    const mine = allFixtures(pack, save).find((f) => f.round === r && !f.bye && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId));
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
  const mine = allFixtures(pack, save)
    .filter((f) => !f.bye && !f.special && f.awayTeamId && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId))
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
