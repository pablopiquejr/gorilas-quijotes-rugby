import type { AttrKey, CampaignState, Division, Fixture, MadridFormat, Pack, PackMeta, Player, SeasonOutcome, SeasonSave, Team } from '../data/types';
import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../data/types';
import { clampStat } from '../data/positions';
import { hashStr, mulberry32 } from '../game/rng';
import { allFixtures, simulateRoundsUpTo, standings, type TableKey } from './season';
import { DIVISION_GAP, SPAIN_RANK, nationHidden } from './strength';

/**
 * Modo Campaña: los Gorilas suben y bajan entre 3ª Regional, 2ª División y 1ª División.
 *  - 3ª Regional: dos grupos (9 + 8) y 2ª fase. Suben los 2 primeros del Grupo Ascenso.
 *  - 2ª División: dos grupos (12 + 12) y 2ª fase. Suben los 2 primeros del Grupo Ascenso; bajan los 2 últimos del Grupo Permanencia.
 *  - 1ª División: liga de 9 a doble vuelta. El campeón es lo máximo (a DH B y DH no subimos: somos un equipo social); bajan los 2 últimos.
 * Cada temporada se juega la división de los Gorilas; las otras dos se simulan al acabar para decidir quién sube y quién baja.
 * La 1ª temporada (2026/2027) de 3ª usa el calendario real; las demás se generan.
 */
export const CAMPAIGN_PACK = 'madrid-gorilas';
export const ME = 'GQJ';
export const SPECIAL_ID = 'especial-esp';

export interface DivisionDef {
  div: Division;
  packId: string;
  name: string;
  competition: string;
  groups: string[];
  format?: { type: 'madrid-3r'; promoteTop: number; ascend: number };
  up: number;
  down: number;
  /** día de partido: 0 domingo, 6 sábado */
  weekday: number;
  time: string;
  double?: boolean;
}

export const DIVISIONS: Record<Division, DivisionDef> = {
  3: { div: 3, packId: 'madrid-gorilas', name: '3ª Regional', competition: 'Liga Autonómica - 3ª Regional', groups: ['A', 'B'], format: { type: 'madrid-3r', promoteTop: 4, ascend: 2 }, up: 2, down: 0, weekday: 6, time: '16:00' },
  2: { div: 2, packId: 'madrid-2div', name: '2ª División', competition: 'Liga Autonómica - 2ª División', groups: ['A', 'B'], format: { type: 'madrid-3r', promoteTop: 6, ascend: 2 }, up: 2, down: 2, weekday: 0, time: '12:00' },
  1: { div: 1, packId: 'madrid-1div', name: '1ª División', competition: 'Liga Autonómica - 1ª División', groups: ['A'], up: 0, down: 2, weekday: 0, time: '12:00', double: true },
};

/** Los tres paquetes de datos de la campaña (la 3ª con la plantilla editada de los Gorilas). */
export type CampaignBase = Record<Division, Pack>;

export const seasonLabel = (year: number) => `${year}/${year + 1}`;
export const isCampaignSave = (s: SeasonSave | null | undefined): boolean => !!s && s.packId === CAMPAIGN_PACK && s.controlledTeamId === ME;

interface TeamIndex { teams: Map<string, Team> }
const indexCache = new WeakMap<CampaignBase, TeamIndex>();
function teamIndex(base: CampaignBase): TeamIndex {
  const hit = indexCache.get(base);
  if (hit) return hit;
  const teams = new Map<string, Team>();
  for (const d of [3, 2, 1] as Division[]) for (const t of base[d].teams) if (!teams.has(t.teamId)) teams.set(t.teamId, t);
  const idx = { teams };
  indexCache.set(base, idx);
  return idx;
}

export function initialPyramid(base: CampaignBase): CampaignState['pyramid'] {
  const g = (p: Pack, grp: string) => p.teams.filter((t) => !t.guest && (t.group ?? 'A') === grp).map((t) => t.teamId);
  return {
    3: { A: g(base[3], 'A'), B: g(base[3], 'B') },
    2: { A: g(base[2], 'A'), B: g(base[2], 'B') },
    1: { A: base[1].teams.filter((t) => !t.guest).map((t) => t.teamId) },
  };
}

export function newCampaign(base: CampaignBase, legacy = false): CampaignState {
  return { year: 2026, division: 3, goal: 'realista', goalChosen: false, pyramid: initialPyramid(base), past: [], ...(legacy ? { legacy: true } : {}) };
}

/** La 1ª temporada de 3ª (y las partidas de antes) usan el calendario real del paquete. */
const usesRealSchedule = (c: CampaignState) => c.division === 3 && (c.year === 2026 || !!c.legacy);

// ---------------------------------------------------------------------------
// Calendario generado

type Pair = [string, string | null];

/** Liga a una vuelta (método del círculo); con número impar, cada jornada descansa uno ([id, null]). */
function circle(ids: string[]): Pair[][] {
  const list: (string | null)[] = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rounds: Pair[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const ms: Pair[] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a && b) ms.push(i === 0 ? (r % 2 ? [b, a] : [a, b]) : (r + i) % 2 ? [a, b] : [b, a]);
      else if (a || b) ms.push([(a || b)!, null]);
    }
    rounds.push(ms);
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

function shuffled<T>(arr: T[], rnd: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
/** Del 20 de diciembre al 6 de enero no se juega. */
const xmas = (d: Date) => { const m = d.getUTCMonth(), day = d.getUTCDate(); return (m === 11 && day >= 20) || (m === 0 && day <= 6); };

/** Fechas de jornada: desde el primer sábado/domingo de octubre, semanales, con un fin de semana libre cada 4 y parón de Navidad. */
function matchDates(year: number, n: number, weekday: number): string[] {
  let d = new Date(Date.UTC(year, 9, 1, 12));
  while (d.getUTCDay() !== weekday) d = addDays(d, 1);
  const out: string[] = [];
  let streak = 0;
  while (out.length < n) {
    if (xmas(d)) { d = addDays(d, 7); continue; }
    if (streak === 4) { streak = 0; d = addDays(d, 7); continue; }
    out.push(iso(d));
    streak++;
    d = addDays(d, 7);
  }
  return out;
}

/** Inicio de la 2ª fase: dos semanas después de la última jornada, y nunca antes del 9 de enero. */
function phase2StartFor(schedule: Fixture[], weekday: number, year: number): string {
  const last = schedule.reduce((m, f) => (f.date > m ? f.date : m), '');
  let d = addDays(new Date(last + 'T12:00:00Z'), 14);
  const min = new Date(Date.UTC(year + 1, 0, 9, 12));
  if (d < min) d = min;
  while (d.getUTCDay() !== weekday) d = addDays(d, 1);
  return iso(d);
}

export function generateSchedule(div: Division, groups: Record<string, string[]>, year: number, venueOf: (id: string) => string | null, seed: number): Fixture[] {
  const d = DIVISIONS[div];
  const rnd = mulberry32(seed);
  const perGroup = Object.entries(groups).map(([g, ids]) => {
    const first = circle(shuffled(ids, rnd));
    const legs = d.double ? [...first, ...first.map((ms) => ms.map(([h, a]) => (a ? [a, h] : [h, null]) as Pair))] : first;
    return [g, legs] as const;
  });
  const nRounds = Math.max(...perGroup.map(([, r]) => r.length));
  const dates = matchDates(year, nRounds, d.weekday);
  const out: Fixture[] = [];
  for (const [g, rounds] of perGroup) {
    const tag = d.format ? { stage: 'P1' as const, group: g } : {};
    rounds.forEach((ms, i) => {
      const round = i + 1, date = dates[i];
      const pre = d.format ? `${g.toLowerCase()}-r${round}` : `r${round}`;
      ms.forEach(([h, a], j) => {
        if (a === null) out.push({ id: `${pre}-bye-${h}`, round, date, time: null, homeTeamId: h, awayTeamId: null, venue: null, played: false, result: null, bye: true, ...tag });
        else out.push({ id: `${pre}-m${j + 1}`, round, date, time: d.time, homeTeamId: h, awayTeamId: a, venue: venueOf(h), played: false, result: null, ...tag });
      });
    });
  }
  return out;
}

const seasonSeed = (save: SeasonSave, extra = '') => hashStr(`${save.createdAt}|${save.seasonIndex}|${extra}`);

// ---------------------------------------------------------------------------
// Paquete de la temporada

/** Lo que mejoran los Gorilas por cada temporada de campaña ya jugada, en cada estadística. */
export const GROWTH_PER_SEASON = 0.5;
/** Mejora acumulada de los Gorilas: +0,5 por temporada (tras 3 temporadas, +1,5). */
export const campaignGrowth = (c: CampaignState | undefined) => (c ? GROWTH_PER_SEASON * c.past.length : 0);

/** Jugador con la mejora de la campaña: cada estadística sube `g` sin pasar nunca de 10. */
export function grownPlayer(p: Player, g: number): Player {
  if (g <= 0) return p;
  const attributes = { ...p.attributes };
  for (const k of Object.keys(attributes) as AttrKey[]) attributes[k] = clampStat(Math.round((attributes[k] + g) * 10) / 10);
  return { ...p, attributes, baseAttributes: p.attributes };
}

/** Monta el paquete de la temporada de campaña: los equipos de la división de los Gorilas, sus plantillas y el calendario. */
export function composeCampaignPack(base: CampaignBase, save: SeasonSave): Pack {
  const c = save.campaign!;
  const d = DIVISIONS[c.division];
  const idx = teamIndex(base);
  const groups = c.pyramid[c.division];
  const teams: Team[] = [];
  for (const g of Object.keys(groups)) {
    for (const id of groups[g]) {
      const t = idx.teams.get(id);
      if (!t) continue;
      const { group: _old, ...rest } = t;
      // por detrás, cada categoría juega con algo más de nivel que la de abajo (los Gorilas, por su plantilla)
      const gap = id === ME ? 0 : DIVISION_GAP[c.division];
      teams.push(d.format ? { ...rest, group: g, gap } : { ...rest, gap });
    }
  }
  // la Selección Española de la final: como selección, por detrás juega por encima de 10 (con su nivel de ranking)
  const guests = base[3].teams.filter((t) => t.guest).map((t) => ({ ...t, gap: Math.max(0, nationHidden(SPAIN_RANK) - Math.min(10, t.aiLevel ?? 10)) }));
  const all = [...teams, ...guests];
  const ids = new Set(all.map((t) => t.teamId));
  const seen = new Set<string>();
  const growth = campaignGrowth(c);
  const roster = [...base[3].roster, ...base[2].roster, ...base[1].roster]
    .filter((p) => ids.has(p.teamId) && !seen.has(p.id) && !!seen.add(p.id))
    .map((p) => (p.teamId === ME ? grownPlayer(p, growth) : p));
  const real = usesRealSchedule(c);
  const schedule = real ? base[3].schedule : generateSchedule(c.division, groups, c.year, (id) => idx.teams.get(id)?.stadium ?? null, seasonSeed(save, 'cal'));
  const meta: PackMeta = {
    schemaVersion: SCHEMA_VERSION, id: CAMPAIGN_PACK, name: 'Modo Campaña - Gorilas Quijotes', mode: 'campaign', controlledTeamId: ME,
    season: real ? base[3].meta.season : seasonLabel(c.year),
    competition: d.competition,
    description: base[3].meta.description,
    format: d.format ? { ...d.format, phase2Start: real ? (base[3].meta.format as MadridFormat).phase2Start : phase2StartFor(schedule, d.weekday, c.year), phase2Days: 7 } : undefined,
    growth,
  };
  return { meta, teams: all, roster, schedule };
}

// ---------------------------------------------------------------------------
// Fin de temporada: quién sube, quién baja

interface DivResult {
  up: string[];
  down: string[];
  champion: string;
  /** puesto de cada equipo en su tabla final */
  rank: Map<string, { pos: number; table: string; points: number }>;
}

function divisionResult(div: Division, pack: Pack, save: SeasonSave): DivResult {
  const d = DIVISIONS[div];
  const rank = new Map<string, { pos: number; table: string; points: number }>();
  if (d.format) {
    const asc = standings(pack, save, { stage: 'ASC', group: 'ASC', label: 'Grupo Ascenso' } as TableKey);
    const per = standings(pack, save, { stage: 'PER', group: 'PER', label: 'Grupo Permanencia' } as TableKey);
    asc.forEach((r, i) => rank.set(r.teamId, { pos: i + 1, table: 'Grupo Ascenso', points: r.PTS }));
    per.forEach((r, i) => rank.set(r.teamId, { pos: i + 1, table: 'Grupo Permanencia', points: r.PTS }));
    return { up: asc.slice(0, d.up).map((r) => r.teamId), down: d.down ? per.slice(-d.down).map((r) => r.teamId) : [], champion: asc[0]?.teamId ?? '', rank };
  }
  const t = standings(pack, save, { label: d.name });
  t.forEach((r, i) => rank.set(r.teamId, { pos: i + 1, table: d.name, points: r.PTS }));
  return { up: [], down: d.down ? t.slice(-d.down).map((r) => r.teamId) : [], champion: t[0]?.teamId ?? '', rank };
}

/** Temporada entera de una división que no juegan los Gorilas (todo simulado, determinista). */
function simulateDivision(div: Division, groups: Record<string, string[]>, idx: TeamIndex, year: number, seed: number): DivResult {
  const d = DIVISIONS[div];
  const teams: Team[] = [];
  for (const [g, list] of Object.entries(groups)) for (const id of list) {
    const t = idx.teams.get(id);
    if (t) teams.push({ ...t, group: d.format ? g : undefined, isPlayerControlled: false });
  }
  const schedule = generateSchedule(div, groups, year, (id) => idx.teams.get(id)?.stadium ?? null, seed);
  const meta = {
    schemaVersion: SCHEMA_VERSION, id: 'sim-' + div, name: d.name, mode: 'tournament', controlledTeamId: null, competition: d.competition,
    format: d.format ? { ...d.format, phase2Start: phase2StartFor(schedule, d.weekday, year), phase2Days: 7 } : undefined,
  } as PackMeta;
  const pack: Pack = { meta, teams, roster: [], schedule };
  const save = { schemaVersion: SCHEMA_VERSION, packId: meta.id, seasonIndex: 0, controlledTeamId: '', createdAt: String(seed), updatedAt: '', fixtures: {}, history: [] } as SeasonSave;
  simulateRoundsUpTo(pack, save, 9999, DEFAULT_SETTINGS);
  if (save.phase2) simulateRoundsUpTo(pack, save, 9999, DEFAULT_SETTINGS);
  return divisionResult(div, pack, save);
}

/** Reparte una división en sus grupos: los que siguen, en el suyo; los nuevos, a los huecos. Los Gorilas, al Grupo A. */
function regroup(groups: Record<string, string[]>, leaving: Set<string>, arriving: string[]): Record<string, string[]> {
  const keys = Object.keys(groups);
  const size: Record<string, number> = Object.fromEntries(keys.map((k) => [k, groups[k].length]));
  const out: Record<string, string[]> = Object.fromEntries(keys.map((k) => [k, groups[k].filter((id) => !leaving.has(id))]));
  const order = [...arriving].sort((a, b) => (a === ME ? -1 : b === ME ? 1 : 0));
  for (const id of order) {
    let k = keys.reduce((best, x) => (size[x] - out[x].length > size[best] - out[best].length ? x : best), keys[0]);
    if (id === ME && keys.includes('A') && keys.length > 1) {
      if (out.A.length >= size.A) {
        const other = keys.find((x) => x !== 'A')!;
        out[other].push(out.A.pop()!);
      }
      k = 'A';
    }
    out[k].push(id);
  }
  return out;
}

function advancePyramid(pyr: CampaignState['pyramid'], res: Record<Division, DivResult>): CampaignState['pyramid'] {
  const down1 = new Set(res[1].down);
  return {
    1: { A: [...pyr[1].A.filter((id) => !down1.has(id)), ...res[2].up] },
    2: regroup(pyr[2], new Set([...res[2].up, ...res[2].down]), [...res[1].down, ...res[3].up]),
    3: regroup(pyr[3], new Set(res[3].up), [...res[2].down]),
  };
}

/** Resultado de la temporada de los Gorilas y equipos de cada división para la siguiente. */
export function computeSeasonResult(base: CampaignBase, pack: Pack, save: SeasonSave): NonNullable<CampaignState['result']> {
  const c = save.campaign!;
  const idx = teamIndex(base);
  const res = {} as Record<Division, DivResult>;
  for (const div of [1, 2, 3] as Division[]) {
    res[div] = div === c.division ? divisionResult(div, pack, save) : simulateDivision(div, c.pyramid[div], idx, c.year, seasonSeed(save, 'div' + div));
  }
  const mine = res[c.division];
  const me = mine.rank.get(ME) ?? { pos: 0, table: '', points: 0 };
  let outcome: SeasonOutcome = 'stay';
  if (c.division === 1 && mine.champion === ME) outcome = 'champion';
  else if (mine.up.includes(ME)) outcome = 'up';
  else if (mine.down.includes(ME)) outcome = 'down';
  const next = (outcome === 'up' ? c.division - 1 : outcome === 'down' ? c.division + 1 : c.division) as Division;
  return { outcome, pos: me.pos, table: me.table, points: me.points, next, nextPyramid: advancePyramid(c.pyramid, res), champion: mine.champion, up: mine.up, down: mine.down };
}

/** ¿Se ha cumplido el objetivo de la campaña? Campeón de 1ª siempre; ascenso solo en la reducida. */
export function goalReached(c: CampaignState): 'champion' | 'ascent' | null {
  const o = c.result?.outcome;
  if (o === 'champion') return 'champion';
  if (o === 'up' && c.goal === 'reducida') return 'ascent';
  return null;
}

/** Campaña de la temporada siguiente (sube, baja o se queda). */
export function nextCampaignState(c: CampaignState): CampaignState {
  const r = c.result!;
  return {
    year: c.year + 1, division: r.next, goal: c.goal, goalChosen: false, peaceful: c.peaceful, pyramid: r.nextPyramid,
    past: [...c.past, { season: seasonLabel(c.year), division: c.division, pos: r.pos, table: r.table, points: r.points, outcome: r.outcome }],
  };
}

/** Partido especial: la Selección Española viene al Ceferino Toribio de Yuncos. */
export function makeSpecialFixture(pack: Pack, save: SeasonSave): Fixture {
  const c = save.campaign!;
  const maxRound = Math.max(0, ...allFixtures(pack, save).map((f) => f.round));
  const me = pack.teams.find((t) => t.teamId === ME);
  return {
    id: SPECIAL_ID, round: maxRound + 1, date: `${c.year + 1}-06-12`, time: '19:00', homeTeamId: ME, awayTeamId: 'ESP',
    venue: me?.stadium ?? 'Ceferino Toribio de Yuncos', played: false, result: null, special: true,
  };
}

/** Texto del logro que cierra la campaña (copa / ascenso). */
export function finaleTitle(c: CampaignState): { title: string; sub: string } {
  const r = c.result;
  const div = DIVISIONS[c.division];
  if (c.finale?.reason === 'champion' || r?.outcome === 'champion') return { title: '¡CAMPEONES!', sub: `1ª DIVISIÓN DE MADRID · ${seasonLabel(c.year)}` };
  const nextName = r ? DIVISIONS[r.next].name.toUpperCase() : '';
  if (r && r.pos === 1) return { title: '¡CAMPEONES!', sub: `${div.name.toUpperCase()} · ASCENSO A ${nextName}` };
  return { title: '¡ASCENSO!', sub: `DE ${div.name.toUpperCase()} A ${nextName} · ${seasonLabel(c.year)}` };
}

export const outcomeText: Record<SeasonOutcome, string> = { up: 'Ascenso', down: 'Descenso', stay: 'Permanencia', champion: 'Campeón' };
