import { DEFAULT_SETTINGS, SCHEMA_VERSION, type Lineup, type Pack, type Player, type SeasonSave, type Settings, type Team, type Fixture, type PackMeta } from '../data/types';

/**
 * Persistencia local-first. Todas las claves empiezan por "gqj_".
 *  - gqj_settings
 *  - gqj_active                      -> { packId, seasonIndex }
 *  - gqj_save_${packId}_season_${n}  -> SeasonSave
 *  - gqj_roster_${packId}            -> Player[] (plantilla editada del equipo controlado + altas)
 *  - gqj_lineup_${packId}_${teamId}  -> Lineup
 *  - gqj_custompack                  -> { meta, teams, roster, schedule }
 *  - gqj_tutorial                    -> 'done' | 'skipped' (ya se ofreció el tutorial)
 *  - gqj_quick                       -> últimos equipos y campo del partido rápido
 */
const PREFIX = 'gqj_';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('No se pudo guardar', key, e);
  }
}

export const saveKey = (packId: string, seasonIndex: number) => `${PREFIX}save_${packId}_season_${seasonIndex}`;

export function loadSettings(): Settings {
  const stored = read<Partial<Settings> | null>(PREFIX + 'settings', null);
  const s = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  // ajustes de antes: los controles en pantalla pasan a estar apagados de serie (una sola vez; luego manda lo que elijas)
  if (stored && (stored.settingsV ?? 1) < 2) { s.showHints = false; s.settingsV = 2; saveSettings(s); }
  return s;
}
export function saveSettings(s: Settings) { write(PREFIX + 'settings', s); }

export function loadActive(): { packId: string; seasonIndex: number } | null {
  return read(PREFIX + 'active', null);
}
export function saveActive(a: { packId: string; seasonIndex: number } | null) {
  if (a) write(PREFIX + 'active', a); else localStorage.removeItem(PREFIX + 'active');
}

/** El tutorial se ofrece una vez antes de la primera temporada; luego queda en el menú. */
export function tutorialSeen(): boolean {
  return read<string | null>(PREFIX + 'tutorial', null) !== null;
}
export function setTutorialSeen(v: 'done' | 'skipped') { write(PREFIX + 'tutorial', v); }

/** Lo último elegido en el partido rápido. */
export interface QuickMemo { mine?: string; rival?: string; catA: string; catB: string; venue: string; userHome: boolean }
export function loadQuickMemo(): QuickMemo {
  return { catA: '3ª Regional', catB: 'Selecciones', venue: '', userHome: true, ...read<Partial<QuickMemo> | null>(PREFIX + 'quick', null) };
}
export function saveQuickMemo(m: QuickMemo) { write(PREFIX + 'quick', m); }

/** Equipos inventados que tuvo el Grupo B de 3ª Regional antes de tener los reales. */
const OLD_FICTIONAL_B = new Set(['LOB', 'HAL', 'CIE', 'CUE', 'ZOR', 'BUH', 'JAB', 'LIN', 'COR']);

function migrate(s: SeasonSave): SeasonSave {
  if (!s.history) s.history = [];
  if (!s.fixtures) s.fixtures = {};
  // Grupo B real (20/12/2026): sus partidos simulados con los equipos inventados se vuelven a simular
  // con los reales, y si la 2ª fase ya se había sorteado con ellos, se vuelve a sortear.
  if (s.packId === 'madrid-gorilas' && !s.realGroupB) {
    for (const id of Object.keys(s.fixtures)) if (id.startsWith('b-')) delete s.fixtures[id];
    if (s.phase2?.some((f) => OLD_FICTIONAL_B.has(f.homeTeamId) || (!!f.awayTeamId && OLD_FICTIONAL_B.has(f.awayTeamId)))) {
      for (const f of s.phase2) delete s.fixtures[f.id];
      s.phase2 = undefined;
    }
    s.realGroupB = true;
  }
  s.schemaVersion = SCHEMA_VERSION;
  return s;
}

export function loadSeason(packId: string, seasonIndex: number): SeasonSave | null {
  const s = read<SeasonSave | null>(saveKey(packId, seasonIndex), null);
  if (!s) return null;
  if (s.schemaVersion > SCHEMA_VERSION) console.warn('Partida guardada con una versión más nueva del juego');
  return migrate(s);
}
export function saveSeason(s: SeasonSave) {
  s.updatedAt = new Date().toISOString();
  write(saveKey(s.packId, s.seasonIndex), s);
}
export function deleteSeason(packId: string, seasonIndex: number) {
  localStorage.removeItem(saveKey(packId, seasonIndex));
}
export function newSeason(packId: string, seasonIndex: number, controlledTeamId: string): SeasonSave {
  const now = new Date().toISOString();
  return { schemaVersion: SCHEMA_VERSION, packId, seasonIndex, controlledTeamId, createdAt: now, updatedAt: now, fixtures: {}, history: [], lastStats: null, realGroupB: true };
}
/** Índices de temporada guardados de un paquete (la campaña va sumando temporadas). */
export function seasonIndexes(packId: string): number[] {
  const pre = `${PREFIX}save_${packId}_season_`;
  const out: number[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(pre)) { const n = Number(k.slice(pre.length)); if (Number.isInteger(n)) out.push(n); }
    }
  } catch { /* almacenamiento bloqueado por el navegador: se juega sin guardar */ }
  return out.sort((x, y) => x - y);
}
export function latestSeasonIndex(packId: string): number | null {
  const all = seasonIndexes(packId);
  return all.length ? all[all.length - 1] : null;
}
/** Última temporada de la campaña de los Gorilas (la que se continúa desde el menú). */
export function latestCampaignIndex(): number | null {
  for (const n of seasonIndexes('madrid-gorilas').reverse()) {
    const s = loadSeason('madrid-gorilas', n);
    if (s && s.controlledTeamId === 'GQJ') return n;
  }
  return null;
}
/** Borra todas las temporadas de un paquete (nueva campaña). La plantilla editada y las alineaciones se conservan. */
export function deleteAllSeasons(packId: string) {
  for (const n of seasonIndexes(packId)) localStorage.removeItem(saveKey(packId, n));
}
export function listSeasons(): SeasonSave[] {
  const out: SeasonSave[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(PREFIX + 'save_')) {
      const s = read<SeasonSave | null>(k, null);
      if (s) out.push(s);
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function loadRosterOverride(packId: string): Player[] | null {
  return read<Player[] | null>(`${PREFIX}roster_${packId}`, null);
}
export function saveRosterOverride(packId: string, players: Player[] | null) {
  if (players) write(`${PREFIX}roster_${packId}`, players);
  else localStorage.removeItem(`${PREFIX}roster_${packId}`);
}

export function loadLineup(packId: string, teamId: string): Lineup | null {
  return read<Lineup | null>(`${PREFIX}lineup_${packId}_${teamId}`, null);
}
export function saveLineup(packId: string, teamId: string, l: Lineup) {
  write(`${PREFIX}lineup_${packId}_${teamId}`, l);
}

export interface CustomPackData { meta: PackMeta; teams: Team[]; roster: Player[]; schedule: Fixture[] }
export function loadCustomPack(): CustomPackData | null { return read<CustomPackData | null>(PREFIX + 'custompack', null); }
export function saveCustomPack(p: CustomPackData | null) {
  if (p) write(PREFIX + 'custompack', p); else localStorage.removeItem(PREFIX + 'custompack');
}

/** Copia de seguridad completa (todas las claves gqj_) para mover partidas entre dispositivos. */
export function exportAll(): string {
  const data: Record<string, unknown> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(PREFIX)) data[k] = read(k, null);
  }
  return JSON.stringify({ app: 'gqj-rugby', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data });
}
export function importAll(json: string): number {
  const parsed = JSON.parse(json);
  if (parsed.app !== 'gqj-rugby' || typeof parsed.data !== 'object') throw new Error('Archivo de copia no válido');
  let n = 0;
  for (const [k, v] of Object.entries(parsed.data)) {
    if (k.startsWith(PREFIX)) { write(k, v); n++; }
  }
  return n;
}

/** Pide al navegador almacenamiento persistente (evita que iOS/Android borren la partida). */
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch { /* ignore */ }
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function pickFile(accept = 'application/json,.json'): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return reject(new Error('Sin archivo'));
      f.text().then(resolve, reject);
    };
    input.click();
  });
}

export type { Pack };
