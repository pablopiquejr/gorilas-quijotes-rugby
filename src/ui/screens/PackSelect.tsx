import { useEffect, useState } from 'react';
import type { Pack, PackIndex } from '../../data/types';
import { DataManager } from '../../data/DataManager';
import { loadSeason } from '../../save/storage';
import { Crest } from '../common';
import { teamLevel } from '../../season/season';
import { sfx } from '../../game/audio';

export function PackSelect({ onBack, onOpen }: { onBack: () => void; onOpen: (packId: string, idx: number, teamId: string | undefined, fresh: boolean) => void }) {
  const [index, setIndex] = useState<PackIndex | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [pack, setPack] = useState<Pack | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { DataManager.getIndex().then(setIndex).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (sel) DataManager.getPack(sel).then(setPack).catch((e) => setErr(e.message)); }, [sel]);

  const existing = sel ? loadSeason(sel, 0) : null;

  return (
    <div className="screen">
      <div className="row between">
        <h2 className="pink">Torneos y paquetes de datos</h2>
        <button className="dark sm" onClick={onBack}>Volver</button>
      </div>
      <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
        <div className="panel col scroll" style={{ flex: '0 0 40%' }}>
          {[['Clubes', false], ['Selecciones', true]].map(([title, nat]) => (
            <div key={title as string} className="col" style={{ gap: 0 }}>
              <div className="small gold" style={{ margin: '4px 0 2px' }}>{title}</div>
              {index?.packs.filter((p) => p.mode !== 'campaign' && (p.kind === 'nations') === nat).map((p) => (
                <div key={p.id} className={'list-item' + (sel === p.id ? ' sel' : '')} onClick={() => { sfx.click(); setSel(p.id); setPack(null); }}>
                  <div className="col" style={{ gap: 2 }}>
                    <b>{p.name}</b>
                    <span className="small muted">{p.description}</span>
                  </div>
                </div>
              ))}
            </div>
          ))}
          {err && <div className="red small">{err}</div>}
        </div>
        <div className="panel col grow scroll">
          {!sel && <div className="muted">Elige un paquete.</div>}
          {pack && (
            <>
              <h3>{pack.meta.competition} · {pack.meta.season}</h3>
              <div className="small muted">{pack.meta.description}</div>
              {pack.meta.notes?.map((n, i) => <div key={i} className="small muted">· {n}</div>)}
              {existing && (
                <div className="row">
                  <button className="green grow" onClick={() => onOpen(pack.meta.id, 0, undefined, false)}>Continuar temporada ({pack.teams.find((t) => t.teamId === existing.controlledTeamId)?.name})</button>
                </div>
              )}
              <div className="small gold">{existing ? 'O empieza de nuevo con:' : 'Elige tu equipo:'}</div>
              <div className="row wrap">
                {pack.teams.filter((t) => !t.guest).map((t) => (
                  <button key={t.teamId} className="dark" style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                    onClick={() => { if (!existing || confirm('¿Empezar una nueva temporada? Se sobrescribirá la guardada.')) onOpen(pack.meta.id, 0, t.teamId, true); }}>
                    <Crest team={t} /> <span>{t.shortName || t.name}<br /><span className="small muted">Nivel {teamLevel(pack, t.teamId).toFixed(0)}</span></span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
