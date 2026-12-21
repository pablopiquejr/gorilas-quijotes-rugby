import { useEffect, useMemo, useState } from 'react';
import type { Fixture, Pack, PackIndexEntry, Player, SeasonSave, Settings, Team } from '../../data/types';
import { SCHEMA_VERSION } from '../../data/types';
import { DataManager } from '../../data/DataManager';
import { latestCampaignIndex, loadCustomPack, loadQuickMemo, loadSeason, newSeason, saveQuickMemo } from '../../save/storage';
import { CAMPAIGN_PACK, ME, campaignGrowth, grownPlayer } from '../../season/campaign';
import { DIFF_OFFSET, cupFormat, teamLevel, xvAverage } from '../../season/season';
import { ALL_STAR_TEAM, POLLOS_TEAM, allStarSquad, pollosSquad } from '../../data/special';
import { MAX_STAT, clampStat, playerAverage } from '../../data/positions';
import { Crest } from '../common';
import { sfx } from '../../game/audio';

const SPECIAL = 'Especiales';
/** Lo que suma un club de 1ª División. */
const TOP_CLUB = 5;

/** Partido suelto listo para jugar: paquete de dos equipos, temporada en memoria y el partido. */
export interface QuickGame { pack: Pack; save: SeasonSave; fixture: Fixture }

/**
 * Cada competición tiene su escala de nivel (el mejor club de cada división tiene 10). Para poder cruzar
 * categorías, cada una suma lo que le corresponde y sale la fuerza de cada equipo en una escala común: entre
 * equipos de la misma categoría la dificultad es la de su temporada, y un equipo de 3ª contra una selección
 * se lleva una paliza.
 */
const CATS: { label: string; off: number }[] = [
  { label: 'Selecciones', off: 12 },
  { label: '1ª División', off: TOP_CLUB },
  { label: '2ª División', off: 2.5 },
  { label: '3ª Regional', off: 0 },
  { label: SPECIAL, off: 0 },
  { label: 'Liga personalizada', off: 0 },
];
/**
 * Fuerza de los equipos especiales: los All Star, por encima de cualquier selección; los Pollos, por debajo de su
 * media (con un 3 de velocidad en la línea, rinden menos de lo que dice).
 */
const ALL_STAR_POWER = 24, POLLOS_POWER = 5;
/** La mayor superioridad que se aplica (una selección contra un equipo de 3ª). */
const MAX_GAP = 12;
const catOf = (e: PackIndexEntry) =>
  e.kind === 'nations' ? 'Selecciones' : e.id === 'madrid-1div' ? '1ª División' : e.id === 'madrid-2div' ? '2ª División'
  : e.id === CAMPAIGN_PACK ? '3ª Regional' : e.id === 'custom' ? 'Liga personalizada' : e.name;

interface Entry {
  key: string;
  cat: string;
  team: Team;
  roster: Player[];
  /** Media original de su plantilla (la que se ve en la lista). */
  avg: number;
  /** Lo que ya rinden los nuestros en el campo con sus estadísticas: la media de su mejor quince. */
  own: number;
  /** Fuerza en la escala común a todas las categorías. */
  power: number;
}

const squadAverage = (roster: Player[]) => roster.reduce((s, p) => s + playerAverage(p), 0) / roster.length;
const entryOf = (cat: string, team: Team, roster: Player[], power: number, own = xvAverage(roster)): Entry =>
  ({ key: `${cat}:${team.teamId}`, cat, team, roster, avg: squadAverage(roster), own, power });

/**
 * Con qué nivel jugará el rival (antes de la dificultad elegida en Ajustes): el de los nuestros más lo que nos saca.
 * El tope es 10, como el de cualquier media: si es de otra categoría, lo que sobra va aparte, como superioridad.
 */
function rivalLevel(mine: Entry, rival: Entry): { aiLevel: number; gap: number } {
  const v = mine.own + rival.power - mine.power;
  return { aiLevel: clampStat(v), gap: Math.min(MAX_GAP, Math.max(0, v - MAX_STAT)) };
}

/** Divisiones de clubes, de más a menos. */
const CLUBS = ['1ª División', '2ª División', '3ª Regional'];

/** Pronóstico según lo que somos mejores (o peores) que el rival; `offset` es la dificultad elegida en Ajustes. */
function forecast(a: Entry, b: Entry, offset: number): { text: string; cls: string } {
  const d = a.power - b.power - offset;
  // entre clubes la media es casi la misma en todas las divisiones: lo que pesa es la categoría, y se dice
  const ia = CLUBS.indexOf(a.cat), ib = CLUBS.indexOf(b.cat), clubs = ia >= 0 && ib >= 0;
  const they = clubs && ib < ia ? `: juegan en ${b.cat}` : '', we = clubs && ia < ib ? `: jugamos en ${a.cat}` : '';
  if (d <= -9) return { text: 'Paliza segura: son de otra categoría', cls: 'red' };
  if (d <= -4.5) return { text: 'Son muy superiores' + they, cls: 'red' };
  if (d <= -1.8) return { text: 'Son mejores' + (they || ': habrá que sudar'), cls: 'gold' };
  if (d < 1.8) return { text: 'Partido igualado', cls: 'gold' };
  if (d < 4.5) return { text: 'Somos mejores' + we, cls: 'lime' };
  if (d < 9) return { text: 'Somos muy superiores' + we, cls: 'lime' };
  return { text: 'Paliza a favor: no hay color', cls: 'lime' };
}

export function buildQuickGame(mine: Entry, rival: Entry, userHome: boolean, venue: string): QuickGame {
  // misma sigla (un club y una selección que se llaman igual): el rival cambia la suya y la de sus jugadores
  const clash = mine.team.teamId === rival.team.teamId;
  const rid = clash ? rival.team.teamId.slice(0, 2) + '2' : rival.team.teamId;
  const { group: _g1, ...a } = mine.team;
  const { group: _g2, levelRef: _r, ...b } = rival.team;
  const me: Team = { ...a, isPlayerControlled: true };
  const opp: Team = { ...b, teamId: rid, isPlayerControlled: false, ...rivalLevel(mine, rival) };
  const home = userHome ? me : opp;
  if (venue) home.stadium = venue; // el campo elegido es el del local (y decide la grada del Ceferino)
  const roster = [...mine.roster, ...(clash ? rival.roster.map((p) => ({ ...p, id: 'r-' + p.id, teamId: rid })) : rival.roster)];
  const fixture: Fixture = {
    id: 'quick-1', round: 1, date: new Date().toISOString().slice(0, 10), time: null,
    homeTeamId: home.teamId, awayTeamId: (userHome ? opp : me).teamId, venue: home.stadium || 'Campo neutral',
    played: false, result: null,
  };
  const pack: Pack = {
    meta: { schemaVersion: SCHEMA_VERSION, id: 'quick', name: 'Partido rápido', competition: 'Partido rápido', season: '', mode: 'tournament', controlledTeamId: me.teamId },
    teams: [me, opp], roster, schedule: [fixture],
  };
  return { pack, save: newSeason('quick', 0, me.teamId), fixture };
}

/** Todos los equipos del juego (selecciones, clubes de cada división, los especiales y la liga personalizada) y todos los campos. */
async function loadAll(): Promise<{ entries: Entry[]; venues: [string, string][] }> {
  const idx = await DataManager.getIndex();
  const packs = await Promise.all(idx.packs.map(async (e) => ({ e, p: await DataManager.getPack(e.id).catch(() => null) })));
  // los Gorilas de la campaña, con lo que han mejorado en las temporadas jugadas
  const n = latestCampaignIndex();
  const growth = campaignGrowth(n == null ? undefined : loadSeason(CAMPAIGN_PACK, n)?.campaign);
  const entries: Entry[] = [];
  const seen = new Set<string>();
  const venues = new Map<string, string>();
  for (const { e, p } of packs) {
    if (!p) continue;
    const cat = catOf(e);
    const off = CATS.find((c) => c.label === cat)?.off ?? 0;
    for (const t of p.teams) {
      if (t.guest) continue;
      const key = `${cat}:${t.teamId}`;
      if (seen.has(key)) continue;
      let roster = p.roster.filter((x) => x.teamId === t.teamId);
      if (roster.length < 15) continue;
      seen.add(key);
      const gorilas = t.teamId === ME && e.id === CAMPAIGN_PACK;
      if (gorilas) roster = roster.map((x) => grownPlayer(x, growth));
      const solo: Pack = { meta: { ...p.meta, controlledTeamId: null }, teams: [t], roster, schedule: [] };
      const rel = teamLevel(solo, t.teamId);
      // los Gorilas van subiendo de categoría con la campaña: con un punto de mejora ya son un club de 1ª
      entries.push(entryOf(cat, t, roster, rel + (gorilas ? Math.min(TOP_CLUB, growth * TOP_CLUB) : off)));
      // los campos de la liga personalizada solo si se ha editado (si no, son «Estadio A», «Estadio B»…)
      if (t.stadium && (e.id !== 'custom' || loadCustomPack())) venues.set(t.stadium, t.city || '');
    }
    const cf = cupFormat(p);
    for (const v of [...(cf?.venues ?? []), ...(cf?.finalVenue ? [cf.finalVenue] : [])]) {
      const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(v);
      if (m) venues.set(m[1], m[2]); else if (!venues.has(v)) venues.set(v, '');
    }
  }
  // los especiales salen de la plantilla del club: los All Star, de la editada; Pollo, con sus estadísticas originales
  const club = packs.find((x) => x.e.id === CAMPAIGN_PACK)?.p?.roster.filter((x) => x.teamId === ME) ?? [];
  const pollo = (await DataManager.getBasePack(CAMPAIGN_PACK).catch(() => null))?.roster.find((x) => x.teamId === ME && x.traits?.includes('complainer'));
  if (club.length >= 15) entries.push(entryOf(SPECIAL, ALL_STAR_TEAM, allStarSquad(club), ALL_STAR_POWER));
  if (pollo) entries.push(entryOf(SPECIAL, POLLOS_TEAM, pollosSquad(pollo), POLLOS_POWER, POLLOS_POWER));
  const sorted = [...venues.entries()].sort((x, y) => x[0].localeCompare(y[0], 'es'));
  return { entries, venues: sorted };
}

function TeamList({ title, entries, cats, cat, onCat, sel, other, onPick }: {
  title: string; entries: Entry[]; cats: string[]; cat: string; onCat: (c: string) => void;
  sel?: string; other?: string; onPick: (key: string) => void;
}) {
  const list = entries.filter((e) => e.cat === cat);
  return (
    <div className="panel col quick-list">
      <div className="row between" style={{ gap: 4 }}>
        <b className="gold small">{title}</b>
        <select value={cat} onChange={(e) => onCat(e.target.value)}>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="col scroll grow" style={{ gap: 0, minHeight: 0 }}>
        {list.map((e) => {
          const off = e.key === other; // el mismo equipo no puede jugar contra sí mismo
          return (
            <div key={e.key} className={'list-item' + (sel === e.key ? ' sel' : '') + (off ? ' off' : '')}
              onClick={() => { if (off) return; sfx.click(); onPick(e.key); }}>
              <Crest team={e.team} small /><span className="grow">{e.team.shortName || e.team.name}</span>
              <span className="small muted">{e.team.teamId}</span>
              <b className="small gold quick-avg">{e.avg.toFixed(1)}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function QuickMatch({ settings, last, onBack, onPlay }: {
  settings: Settings; last: string | null; onBack: () => void; onPlay: (g: QuickGame) => void;
}) {
  const [data, setData] = useState<{ entries: Entry[]; venues: [string, string][] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // lo último elegido: se conserva al volver del partido y de una visita a otra
  const [memo] = useState(loadQuickMemo);
  const [catA, setCatA] = useState(memo.catA);
  const [catB, setCatB] = useState(memo.catB);
  const [mine, setMine] = useState(memo.mine);
  const [rival, setRival] = useState(memo.rival);
  const [userHome, setUserHome] = useState(memo.userHome);
  const [venue, setVenue] = useState(memo.venue);

  useEffect(() => { loadAll().then(setData).catch((e) => setErr((e as Error).message)); }, []);
  useEffect(() => { saveQuickMemo({ mine, rival, catA, catB, venue, userHome }); }, [mine, rival, catA, catB, venue, userHome]);

  const cats = useMemo(() => {
    const have = new Set(data?.entries.map((e) => e.cat));
    return [...CATS.map((c) => c.label), ...[...have].filter((c) => !CATS.some((x) => x.label === c))].filter((c) => have.has(c));
  }, [data]);
  const a = data?.entries.find((e) => e.key === mine);
  const b = data?.entries.find((e) => e.key === rival);
  const homeTeam = userHome ? a?.team : b?.team;
  const tip = a && b ? forecast(a, b, DIFF_OFFSET[settings.difficulty]) : null;

  const play = () => {
    if (!a || !b) return;
    sfx.click();
    onPlay(buildQuickGame(a, b, userHome, venue));
  };

  return (
    <div className="screen">
      <div className="row between">
        <h2 className="pink">Partido rápido</h2>
        <button className="dark sm" onClick={onBack}>Volver</button>
      </div>
      {err && <div className="red small">{err}</div>}
      {!data ? <div className="muted">Cargando equipos…</div> : (
        <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
          <TeamList title="TU EQUIPO" entries={data.entries} cats={cats} cat={catA} onCat={setCatA} sel={mine} other={rival} onPick={setMine} />
          <TeamList title="RIVAL" entries={data.entries} cats={cats} cat={catB} onCat={setCatB} sel={rival} other={mine} onPick={setRival} />
          <div className="panel col quick-side">
            <div className="scroll"><div className="col quick-info">
            <div className="row center" style={{ gap: 6 }}>
              <Crest team={a?.team} /><b className="muted">vs</b><Crest team={b?.team} />
            </div>
            <div className="small" style={{ textAlign: 'center' }}>
              <b className="pink">{a ? a.team.shortName || a.team.name : 'Elige tu equipo'}</b> vs <b>{b ? b.team.shortName || b.team.name : 'elige rival'}</b>
            </div>
            <div className="row" style={{ gap: 4 }}>
              <button className={(userHome ? 'green' : 'dark') + ' sm grow'} onClick={() => { sfx.click(); setUserHome(true); }}>Local</button>
              <button className={(!userHome ? 'green' : 'dark') + ' sm grow'} onClick={() => { sfx.click(); setUserHome(false); }}>Visitante</button>
            </div>
            <div className="small muted">Campo</div>
            <select value={venue} onChange={(e) => setVenue(e.target.value)}>
              <option value="">Campo del local{homeTeam?.stadium ? ` (${homeTeam.stadium})` : ''}</option>
              {data.venues.map(([n, c]) => <option key={n} value={n}>{n}{c ? ` · ${c}` : ''}</option>)}
            </select>
            {a && b && tip && (
              <div className="small quick-tip">
                <div className="muted">Media {a.avg.toFixed(1)} ({a.cat}) contra {b.avg.toFixed(1)} ({b.cat})</div>
                <b className={tip.cls}>{tip.text}</b>
              </div>
            )}
            {last && <div className="small gold">Último: {last}</div>}
            </div></div>
            {/* siempre a la vista, aunque la pantalla del navegador sea baja; si falta un equipo, dice cuál */}
            <button className="green" disabled={!a || !b} onClick={play}>{!a ? 'Elige tu equipo' : !b ? 'Elige rival' : '¡A jugar!'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
