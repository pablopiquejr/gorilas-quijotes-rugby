import type { Fixture, Pack, PackIndex, PackMeta, Player, Team } from './types';
import { loadCustomPack, loadRosterOverride } from '../save/storage';
import { capPlayer } from './positions';
import { DIVISIONS, type CampaignBase } from '../season/campaign';
import { DIVISION_PACK, liftDivision } from '../season/strength';

const BUILD_HASH: string = (import.meta.env.VITE_COMMIT_SHA as string | undefined) || __BUILD_TIME__;
const BASE = import.meta.env.BASE_URL;

async function getJson<T>(rel: string): Promise<T> {
  const res = await fetch(`${BASE}data/${rel}?v=${encodeURIComponent(BUILD_HASH)}`);
  if (!res.ok) throw new Error(`No se pudo cargar ${rel} (${res.status})`);
  return res.json() as Promise<T>;
}

class DataManagerImpl {
  private index: PackIndex | null = null;
  private packs = new Map<string, Pack>();

  async getIndex(): Promise<PackIndex> {
    if (!this.index) this.index = await getJson<PackIndex>('index.json');
    return this.index;
  }

  /** Pack base (estático) sin modificaciones locales. */
  async getBasePack(packId: string): Promise<Pack> {
    const cached = this.packs.get(packId);
    if (cached) return cached;
    const idx = await this.getIndex();
    const entry = idx.packs.find((p) => p.id === packId);
    if (!entry) throw new Error(`Pack desconocido: ${packId}`);
    const p = entry.path;
    const [meta, teams, roster, schedule] = await Promise.all([
      getJson<PackMeta>(`${p}/pack.json`),
      getJson<Team[]>(`${p}/teams.json`),
      getJson<Player[]>(`${p}/roster.json`),
      getJson<Fixture[]>(`${p}/schedule.json`),
    ]);
    // 2ª y 1ª: plantillas con la media de su categoría (por encima de la 3ª), según su clasificación
    const div = DIVISION_PACK[packId];
    const pack = div ? liftDivision({ meta, teams, roster, schedule }, div) : { meta, teams, roster, schedule };
    this.packs.set(packId, pack);
    return pack;
  }

  /** Pack con las ediciones locales (plantilla editada / liga personalizada) aplicadas. Nada pasa de 10. */
  async getPack(packId: string): Promise<Pack> {
    let base = await this.getBasePack(packId);
    if (packId === 'custom') {
      const c = loadCustomPack();
      if (c) base = { meta: c.meta, teams: c.teams, roster: c.roster.map(capPlayer), schedule: c.schedule };
    }
    const override = loadRosterOverride(packId);
    if (override && override.length) {
      const teamIds = new Set(override.map((p) => p.teamId));
      const roster = [...base.roster.filter((p) => !teamIds.has(p.teamId)), ...override.map(capPlayer)];
      return { ...base, roster };
    }
    return base;
  }

  /** Los tres paquetes de la campaña (3ª con la plantilla editada de los Gorilas, 2ª y 1ª). */
  async getCampaignBase(): Promise<CampaignBase> {
    const [d3, d2, d1] = await Promise.all([this.getPack(DIVISIONS[3].packId), this.getBasePack(DIVISIONS[2].packId), this.getBasePack(DIVISIONS[1].packId)]);
    return { 3: d3, 2: d2, 1: d1 };
  }

  invalidate(packId?: string) {
    if (packId) this.packs.delete(packId); else this.packs.clear();
  }
}

export const DataManager = new DataManagerImpl();
/** Fecha, hora y minuto de la última actualización, en la hora del dispositivo. */
export const dataSyncLabel = () => {
  const d = new Date(__BUILD_TIME__), p = (n: number) => String(n).padStart(2, '0');
  const when = Number.isNaN(d.getTime()) ? __BUILD_TIME__ : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return `Data Sync: ${when} | v${__APP_VERSION__}`;
};
