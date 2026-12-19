import { useState } from 'react';
import type { Pack, Team, TeamColors } from '../../data/types';
import { generateRoster, roundRobinSchedule } from '../../data/generate';
import { downloadJson, loadCustomPack, saveCustomPack, deleteSeason, saveRosterOverride } from '../../save/storage';
import { DataManager } from '../../data/DataManager';
import { Crest } from '../common';

const COLOR_LABELS: [keyof TeamColors, string][] = [['primary', 'Camiseta'], ['secondary', 'Detalle'], ['shorts', 'Pantalón'], ['awayPrimary', 'Camiseta 2'], ['awaySecondary', 'Detalle 2'], ['awayShorts', 'Pantalón 2']];

/** Editor de equipos de la liga personalizada (Fase 4). Exporta JSON compatible con packs/custom/. */
export function TeamEditor({ pack, onReloadPack, onToast }: { pack: Pack; onReloadPack: () => Promise<Pack>; onToast: (s: string) => void }) {
  const [teams, setTeams] = useState<Team[]>(pack.teams);
  const [sel, setSel] = useState<string>(pack.teams[0]?.teamId);
  const t = teams.find((x) => x.teamId === sel);

  const upd = (patch: Partial<Team>) => setTeams((ts) => ts.map((x) => (x.teamId === sel ? { ...x, ...patch } : x)));

  const add = () => {
    let id = 'NEW';
    for (let i = 1; teams.some((x) => x.teamId === id); i++) id = 'EQ' + i;
    const nt: Team = { teamId: id, name: 'Nuevo Club', shortName: 'Nuevo', city: 'Ciudad', stadium: 'Estadio', isPlayerControlled: false, aiLevel: 5, logo: null,
      colors: { primary: '#455A64', secondary: '#FFC107', shorts: '#FFFFFF', awayPrimary: '#FFFFFF', awaySecondary: '#455A64', awayShorts: '#455A64' } };
    setTeams([...teams, nt]);
    setSel(id);
  };

  const apply = async () => {
    if (teams.length < 2) { onToast('Mínimo 2 equipos'); return; }
    const ids = new Set<string>();
    for (const x of teams) { if (!/^[A-Z0-9]{2,4}$/.test(x.teamId) || ids.has(x.teamId)) { onToast('Siglas inválidas o repetidas: ' + x.teamId); return; } ids.add(x.teamId); }
    if (!confirm('Se regenerarán plantillas y calendario de la liga personalizada y se reiniciará su temporada. ¿Continuar?')) return;
    const prev = loadCustomPack();
    const roster = teams.flatMap((x) => {
      const old = (prev?.roster || pack.roster).filter((p) => p.teamId === x.teamId);
      return old.length ? old : generateRoster(x, x.aiLevel ?? 5);
    });
    const schedule = roundRobinSchedule(teams, new Date().toISOString().slice(0, 10));
    saveCustomPack({ meta: pack.meta, teams, roster, schedule });
    saveRosterOverride('custom', null);
    deleteSeason('custom', 0);
    DataManager.invalidate('custom');
    await onReloadPack();
    onToast('Liga personalizada actualizada. Vuelve al menú → Torneo para empezar.');
  };

  const exportAll = () => {
    const c = loadCustomPack();
    const roster = c?.roster || pack.roster;
    const schedule = c?.schedule || pack.schedule;
    downloadJson('pack.json', pack.meta);
    setTimeout(() => downloadJson('teams.json', teams), 300);
    setTimeout(() => downloadJson('roster.json', roster.filter((p) => teams.some((x) => x.teamId === p.teamId))), 600);
    setTimeout(() => downloadJson('schedule.json', schedule), 900);
  };

  return (
    <div className="col">
      <div className="row between"><h3>Editor de liga personalizada</h3>
        <div className="row"><button className="green sm" onClick={add}>+ Equipo</button><button className="gold sm" onClick={apply}>Aplicar</button><button className="dark sm" onClick={exportAll}>Exportar JSON</button></div>
      </div>
      <div className="row wrap">
        {teams.map((x) => <button key={x.teamId} className={'sm ' + (x.teamId === sel ? 'active dark' : 'dark')} onClick={() => setSel(x.teamId)}>{x.teamId}</button>)}
      </div>
      {t && (
        <div className="col">
          <div className="row"><Crest team={t} />
            <label style={{ width: 70 }}>Siglas<input maxLength={4} value={t.teamId} onChange={(e) => { const v = e.target.value.toUpperCase(); setTeams((ts) => ts.map((x) => (x.teamId === sel ? { ...x, teamId: v } : x))); setSel(v); }} /></label>
            <label className="grow">Nombre<input value={t.name} onChange={(e) => upd({ name: e.target.value })} /></label>
            <label style={{ width: 110 }}>Corto<input value={t.shortName || ''} onChange={(e) => upd({ shortName: e.target.value })} /></label>
          </div>
          <div className="row">
            <label className="grow">Ciudad<input value={t.city} onChange={(e) => upd({ city: e.target.value })} /></label>
            <label className="grow">Estadio<input value={t.stadium} onChange={(e) => upd({ stadium: e.target.value })} /></label>
            <label style={{ width: 90 }}>Nivel IA {t.aiLevel}<input type="range" min={1} max={10} value={t.aiLevel ?? 5} onChange={(e) => upd({ aiLevel: Number(e.target.value) })} /></label>
          </div>
          <div className="row wrap">
            {COLOR_LABELS.map(([k, l]) => <label key={k}>{l}<input type="color" value={t.colors[k]} onChange={(e) => upd({ colors: { ...t.colors, [k]: e.target.value.toUpperCase() } })} /></label>)}
          </div>
          <button className="red sm" style={{ alignSelf: 'flex-start' }} onClick={() => { if (confirm('¿Eliminar equipo?')) { const rest = teams.filter((x) => x.teamId !== sel); setTeams(rest); setSel(rest[0]?.teamId); } }}>Eliminar equipo</button>
        </div>
      )}
      <div className="small muted">Los cambios se aplican a la liga personalizada (packs/custom). "Exportar JSON" descarga pack.json, teams.json, roster.json y schedule.json listos para copiar a public/data/packs/custom/.</div>
    </div>
  );
}
