import { useEffect, useMemo, useState } from 'react';
import type { Appearance, AttrKey, FacialStyle, HairColor, HairStyle, Pack, Player, SeasonSave } from '../../data/types';
import { statsWindow } from '../../season/season';
import { ATTR_KEYS, ATTR_NAME, kitOf } from '../../data/types';
import { MAX_STAT, UNIQUE_POSITIONS, capPlayer, clampStat, playerAverage, displayName } from '../../data/positions';
import { blankPlayer } from '../../data/generate';
import { downloadJson, loadRosterOverride, pickFile, saveRosterOverride } from '../../save/storage';
import { DataManager } from '../../data/DataManager';
import { Portrait } from '../common';
import { clearSpriteCache } from '../../game/render/sprites';

const HAIR_STYLES: [HairStyle, string][] = [['bald', 'Calvo'], ['buzz', 'Rapado'], ['short', 'Corto'], ['fringe', 'Flequillo'], ['curtains', 'Libro abierto'], ['receding', 'Entradas'], ['curly', 'Rizado'], ['mullet', 'Mullet'], ['medium-long', 'Algo largo'], ['long', 'Melena']];
const HAIR_COLORS: [HairColor, string][] = [['black', 'Negro'], ['dark-brown', 'Castaño oscuro'], ['brown', 'Marrón'], ['light-brown', 'Castaño claro'], ['blond', 'Rubio'], ['red', 'Pelirrojo'], ['gray', 'Gris'], ['salt-pepper', 'Canoso'], ['gray-brown', 'Marrón grisáceo'], ['none', '—']];
const FACIAL: [FacialStyle, string][] = [['none', 'Sin barba'], ['stubble', 'Sombra'], ['light-beard', 'Poco poblada'], ['beard', 'Barba'], ['full-beard', 'Poblada'], ['long-beard', 'Larga'], ['goatee', 'Perilla'], ['moustache', 'Bigote'], ['goatee-moustache', 'Perilla y bigote']];
const SKINS: [Appearance['skinTone'], string][] = [['fair', 'Blanco claro'], ['light', 'Blanco'], ['light-medium', 'Blanco algo moreno'], ['medium', 'Algo moreno'], ['tan', 'Moreno'], ['dark', 'Oscuro']];

/** Estadística con un decimal solo si lo tiene (7 · 7.5). */
const fmtStat = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function RosterEditor({ pack, save, teamId, onReloadPack, onToast }: { pack: Pack; save: SeasonSave; teamId: string; onReloadPack: () => Promise<Pack>; onToast: (s: string) => void }) {
  const win = statsWindow(pack, save);
  const growth = pack.meta.growth ?? 0;
  const team = pack.teams.find((t) => t.teamId === teamId)!;
  const [players, setPlayers] = useState<Player[]>(() => pack.roster.filter((p) => p.teamId === teamId));
  const [selId, setSelId] = useState<string | null>(players[0]?.id ?? null);
  const [dirty, setDirty] = useState(false);
  const [kitAway, setKitAway] = useState(false);
  useEffect(() => { setPlayers(pack.roster.filter((p) => p.teamId === teamId)); }, [pack, teamId]);

  const sel = players.find((p) => p.id === selId) || null;
  const sorted = useMemo(() => [...players].sort((a, b) => a.dorsal - b.dorsal || a.name.localeCompare(b.name)), [players]);
  const kit = kitOf(team, kitAway ? 'away' : 'home');

  const update = (patch: Partial<Player>) => {
    if (!sel) return;
    setPlayers((ps) => ps.map((p) => (p.id === sel.id ? { ...p, ...patch } : p)));
    setDirty(true);
  };
  const updAp = (patch: Partial<Appearance>) => sel && update({ appearance: { ...sel.appearance, ...patch } });
  const updAttr = (k: AttrKey, v: number) => { if (win.open && sel) update({ attributes: { ...sel.attributes, [k]: v } }); };

  /**
   * En la campaña las estadísticas que se ven llevan la mejora de las temporadas jugadas; se guardan sin ella
   * (la plantilla base), para que no se sume dos veces: lo que no se ha tocado vuelve a su valor base y lo
   * cambiado se guarda restando la mejora.
   */
  const toBase = (p: Player): Player => {
    const { baseAttributes: _b, ...rest } = p;
    if (!growth) return rest;
    const o = pack.roster.find((x) => x.id === p.id);
    const attributes = { ...p.attributes };
    for (const k of ATTR_KEYS) {
      attributes[k] = o?.baseAttributes && o.attributes[k] === p.attributes[k]
        ? o.baseAttributes[k]
        : clampStat(Math.round((p.attributes[k] - growth) * 10) / 10);
    }
    return { ...rest, attributes };
  };

  const persist = async () => {
    saveRosterOverride(pack.meta.id, players.map(toBase));
    clearSpriteCache();
    await onReloadPack();
    setDirty(false);
    onToast('Plantilla guardada');
  };
  const addPlayer = () => {
    const p = blankPlayer(teamId);
    setPlayers((ps) => [...ps, p]);
    setSelId(p.id);
    setDirty(true);
  };
  const removePlayer = () => {
    if (!sel || !confirm(`¿Eliminar a ${sel.name}?`)) return;
    setPlayers((ps) => ps.filter((p) => p.id !== sel.id));
    setSelId(null);
    setDirty(true);
  };
  const exportRoster = () => {
    const others = pack.roster.filter((p) => p.teamId !== teamId);
    downloadJson('roster.json', [...players, ...others].map(({ baseAttributes: _b, ...p }) => p));
  };
  const importRoster = async () => {
    try {
      const data = JSON.parse(await pickFile()) as Player[];
      if (!Array.isArray(data)) throw new Error('Formato no válido');
      const mine = data.filter((p) => p.teamId === teamId).map(capPlayer);
      if (!mine.length) throw new Error(`El archivo no tiene jugadores de ${teamId}`);
      setPlayers(mine); setSelId(mine[0].id); setDirty(true);
      onToast(`${mine.length} jugadores importados (pulsa Guardar)`);
    } catch (e) { onToast('Error: ' + (e as Error).message); }
  };
  const resetRoster = async () => {
    if (!confirm('¿Restaurar la plantilla oficial? Se perderán tus cambios.')) return;
    saveRosterOverride(pack.meta.id, null);
    DataManager.invalidate(pack.meta.id);
    const p = await onReloadPack();
    setPlayers(p.roster.filter((x) => x.teamId === teamId));
    setDirty(false);
    clearSpriteCache();
    onToast('Plantilla restaurada');
  };
  void loadRosterOverride;

  return (
    <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
      <div className="panel col" style={{ flex: '0 0 34%', minHeight: 0 }}>
        <div className="row wrap">
          <button className="green sm" onClick={addPlayer}>+ Alta</button>
          <button className={'sm ' + (dirty ? 'gold' : 'dark')} onClick={persist} disabled={!dirty}>Guardar</button>
          <button className="dark sm" onClick={exportRoster}>Exportar</button>
          <button className="dark sm" onClick={importRoster} disabled={!win.open} title={win.open ? '' : 'Solo al inicio de temporada y en Navidad'}>Importar</button>
          <button className="red sm" onClick={resetRoster}>Oficial</button>
        </div>
        <div className="scroll">
          {sorted.map((p) => (
            <div key={p.id} className={'list-item' + (p.id === selId ? ' sel' : '')} onClick={() => setSelId(p.id)}>
              <span className="gold" style={{ width: 22, textAlign: 'right' }}>{p.dorsal}</span>
              <span className="grow">{displayName(p)}<br /><span className="small muted">{p.position}</span></span>
              <span className="small">{playerAverage(p).toFixed(1)}</span>
            </div>
          ))}
        </div>
        <div className="small muted">{players.length} jugadores</div>
      </div>
      {sel ? (
        <div className="panel col grow scroll">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="col center" style={{ gap: 2 }} onClick={() => setKitAway(!kitAway)}>
              <Portrait ap={sel.appearance} kit={kit} scale={4} />
              <span className="small muted">{kitAway ? 'Kit 2' : 'Kit 1'} (toca)</span>
            </div>
            <div className="col grow">
              <div className="row">
                <label className="grow">Nombre<input value={sel.name} onChange={(e) => update({ name: e.target.value })} /></label>
                <label style={{ width: 110 }}>Mote<input value={sel.nickname} onChange={(e) => update({ nickname: e.target.value })} /></label>
                <label style={{ width: 60 }}>Dorsal<input type="number" min={0} max={99} value={sel.dorsal} onChange={(e) => update({ dorsal: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })} /></label>
              </div>
              <div className="row">
                <label className="grow">Posición favorita
                  <select value={sel.preferredPositions[0] || sel.position} onChange={(e) => update({ position: e.target.value, preferredPositions: [e.target.value], playablePositions: sel.playablePositions.filter((x) => x !== e.target.value) })}>
                    {UNIQUE_POSITIONS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </label>
                <label style={{ width: 120 }}>Línea
                  <select value={sel.line} onChange={(e) => update({ line: e.target.value as Player['line'] })}>
                    <option value="FORWARD">Delantero</option><option value="BACK">Tres cuartos</option>
                  </select>
                </label>
              </div>
            </div>
          </div>
          <label>Otras posiciones jugables</label>
          <div className="row wrap" style={{ gap: 3 }}>
            {UNIQUE_POSITIONS.filter((p) => !sel.preferredPositions.includes(p)).map((p) => {
              const on = sel.playablePositions.includes(p);
              return <button key={p} className={'sm ' + (on ? 'green' : 'ghost')} onClick={() => update({ playablePositions: on ? sel.playablePositions.filter((x) => x !== p) : [...sel.playablePositions, p] })}>{p}</button>;
            })}
          </div>
          <h3>Estadísticas (1-10) · Media {playerAverage(sel).toFixed(1)}</h3>
          <div className="small" style={{ color: win.open ? 'var(--lime)' : 'var(--muted)' }}>
            {win.open
              ? `⚠ ${win.label}: ÚLTIMO MOMENTO para cambiar estadísticas. En cuanto juegues el próximo partido se bloquean hasta ${win.until}.`
              : `Bloqueadas: solo se cambian al inicio de temporada y en Navidad. Próxima ventana: ${win.nextAt}.`}
            {' '}El aspecto (pelo, barba, altura, casco...) se puede cambiar siempre.
          </div>
          {growth > 0 && (
            <div className="small gold">Experiencia de campaña: +{fmtStat(growth)} en cada estadística por las temporadas jugadas (nunca pasa de 10).</div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
            {ATTR_KEYS.map((k) => (
              <label key={k}>{ATTR_NAME[k]} <b className="gold">{fmtStat(sel.attributes[k])}</b>
                <input type="range" min={1} max={MAX_STAT} step={0.5} value={sel.attributes[k]} disabled={!win.open} onChange={(e) => updAttr(k, Number(e.target.value))} />
              </label>
            ))}
          </div>
          <h3>Rasgos estéticos (sprite)</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            <label>Altura<select value={sel.appearance.height} onChange={(e) => updAp({ height: e.target.value as Appearance['height'] })}><option value="short">Pequeño</option><option value="medium">Mediano</option><option value="tall">Alto</option></select></label>
            <label>Complexión<select value={sel.appearance.build} onChange={(e) => updAp({ build: e.target.value as Appearance['build'] })}><option value="slim">Delgado</option><option value="heavy">Grande</option></select></label>
            <label>Piel<select value={sel.appearance.skinTone} onChange={(e) => updAp({ skinTone: e.target.value as Appearance['skinTone'] })}>{SKINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Ojos<select value={sel.appearance.eyes || 'dark'} onChange={(e) => updAp({ eyes: e.target.value as Appearance['eyes'] })}><option value="dark">Oscuros</option><option value="blue">Azules</option><option value="green">Verdes</option></select></label>
            <label>Pelo<select value={sel.appearance.hair.style} onChange={(e) => updAp({ hair: { ...sel.appearance.hair, style: e.target.value as HairStyle } })}>{HAIR_STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Color pelo<select value={sel.appearance.hair.color} onChange={(e) => updAp({ hair: { ...sel.appearance.hair, color: e.target.value as HairColor } })}>{HAIR_COLORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Barba/bigote<select value={sel.appearance.facialHair.style} onChange={(e) => updAp({ facialHair: { ...sel.appearance.facialHair, style: e.target.value as FacialStyle } })}>{FACIAL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Color barba<select value={sel.appearance.facialHair.color} onChange={(e) => updAp({ facialHair: { ...sel.appearance.facialHair, color: e.target.value as HairColor } })}>{HAIR_COLORS.filter(([v]) => v !== 'none').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Casco
              <span className="row"><input type="checkbox" checked={!!sel.appearance.headgear} onChange={(e) => updAp({ headgear: e.target.checked ? { color: '#F5F5F5', chance: 0.5 } : null })} />
                {sel.appearance.headgear && <input type="color" value={sel.appearance.headgear.color} onChange={(e) => updAp({ headgear: { ...sel.appearance.headgear!, color: e.target.value } })} />}</span>
            </label>
            <label>Tee de patada<input type="color" value={sel.appearance.teeColor || '#FFB300'} onChange={(e) => updAp({ teeColor: e.target.value })} /></label>
          </div>
          <div className="row">
            <label className="grow">Rol especial<input value={sel.specialRole || ''} onChange={(e) => update({ specialRole: e.target.value })} /></label>
          </div>
          <label>Bio / notas<textarea rows={2} value={sel.bio || ''} onChange={(e) => update({ bio: e.target.value })} /></label>
          {sel.appearanceNotes && <div className="small muted">Ficha original: {Object.values(sel.appearanceNotes).filter(Boolean).join(' · ')}</div>}
          <div className="row"><button className="red sm" onClick={removePlayer}>Eliminar jugador</button></div>
        </div>
      ) : <div className="panel grow muted">Selecciona un jugador</div>}
    </div>
  );
}
