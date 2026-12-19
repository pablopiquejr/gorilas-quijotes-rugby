import { useMemo, useState } from 'react';
import type { Fixture, Pack, SeasonSave, Settings } from '../../data/types';
import { kitOf } from '../../data/types';
import { applyAfterMatch, matchdayXV } from '../../season/fatigue';
import { statsWindow } from '../../season/season';
import { fixturesWithResults, formatDate, nextFixture, recordAndAdvance, seasonFinished, simulateScore, skipByeRounds, standings, teamById, teamLabel, teamLevel, seedFor } from '../../season/season';
import { Crest, KitSwatch } from '../common';
import { displayName } from '../../data/positions';
import { RosterEditor } from './RosterEditor';
import { TeamEditor } from './TeamEditor';
import { sfx } from '../../game/audio';

type Tab = 'match' | 'table' | 'calendar' | 'roster' | 'club';

export function SeasonHub(props: {
  pack: Pack; save: SeasonSave; settings: Settings;
  onSave: (s: SeasonSave) => void; onReloadPack: () => Promise<Pack>;
  onPlay: (f: Fixture) => void; onMenu: () => void; onNewSeason: () => void; onToast: (s: string) => void;
}) {
  const { pack, save, settings } = props;
  const [tab, setTab] = useState<Tab>('match');
  const me = teamById(pack, save.controlledTeamId)!;
  const next = nextFixture(pack, save);
  const table = useMemo(() => standings(pack, save), [pack, save]);
  const finished = seasonFinished(pack, save);
  const myPos = table.findIndex((r) => r.teamId === me.teamId) + 1;

  const simulate = (f: Fixture) => {
    if (!confirm('¿Simular este partido sin jugarlo?')) return;
    const home = f.homeTeamId === me.teamId;
    const lu = teamLevel(pack, me.teamId), lo = teamLevel(pack, home ? f.awayTeamId! : f.homeTeamId, settings);
    const r = simulateScore(home ? lu : lo, home ? lo : lu, seedFor(save.createdAt, f.id, 'sim'));
    const s = { ...save, fixtures: { ...save.fixtures } };
    const xv = matchdayXV(pack, save);
    recordAndAdvance(pack, s, f.id, r, settings);
    skipByeRounds(pack, s, settings);
    const inj = applyAfterMatch(pack, s, xv).map(displayName);
    s.lastInjured = inj;
    props.onSave(s);
    props.onToast(`Resultado: ${r.homeScore} - ${r.awayScore}` + (inj.length ? ` · Lesionados: ${inj.join(', ')}` : ''));
  };

  return (
    <div className="screen">
      <div className="row between">
        <div className="row">
          <Crest team={me} />
          <div className="col" style={{ gap: 0 }}>
            <h2>{me.name}</h2>
            <span className="small muted">{pack.meta.competition} · {pack.meta.season} · {myPos}º</span>
          </div>
        </div>
        <button className="dark sm" onClick={props.onMenu}>Menú</button>
      </div>
      <div className="tabs">
        {(['match', 'table', 'calendar', 'roster', 'club'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => { sfx.click(); setTab(t); }}>
            {{ match: 'Partido', table: 'Clasificación', calendar: 'Calendario', roster: 'Plantilla', club: 'Club' }[t]}
          </button>
        ))}
      </div>

      {tab === 'match' && (
        <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
          <div className="panel pinkb col grow center" style={{ gap: 8 }}>
            {next ? (
              <NextMatch pack={pack} f={next} me={me.teamId} onPlay={() => props.onPlay(next)} onSim={() => simulate(next)} />
            ) : null}
            {next && (save.lastInjured?.length ?? 0) > 0 && (
              <div className="small red">Lesionados en el último partido: {save.lastInjured!.join(', ')} · revisa la alineación</div>
            )}
            {next && (() => {
              const w = statsWindow(pack, save);
              return w.open ? (
                <div className="small gold">⚠ {w.label}: último momento para cambiar las estadísticas de los jugadores (pestaña Plantilla). Tras el próximo partido se bloquean hasta {w.until}. El aspecto se cambia cuando quieras.</div>
              ) : null;
            })()}
            {next ? null : (
              <div className="col center" style={{ gap: 8 }}>
                <h2 className="gold">¡Temporada terminada!</h2>
                <div>Campeón: <b className="pink">{teamLabel(teamById(pack, table[0].teamId))}</b></div>
                <div>{me.shortName || me.name}: {myPos}º con {table[myPos - 1].PTS} puntos</div>
                <button className="green" onClick={props.onNewSeason}>Nueva temporada</button>
              </div>
            )}
          </div>
          <div className="panel col scroll" style={{ flex: '0 0 34%' }}>
            <h3>Clasificación</h3>
            <MiniTable pack={pack} rows={table.slice(0, 9)} me={me.teamId} />
            {save.history.length > 0 && (() => {
              const h = save.history[save.history.length - 1];
              const top = Object.entries(h.stats.carries).sort((a, b) => b[1] - a[1])[0];
              return (
                <div className="small" style={{ marginTop: 6 }}>
                  <h3>Último partido</h3>
                  <div>{h.for} - {h.against} · Ensayos {h.stats.tries[0]} · Metros {Math.round(h.stats.metres)}</div>
                  {top && <div className="muted">Mejor portador: {top[0]} ({Math.round(top[1])} m)</div>}
                </div>
              );
            })()}
            {finished && <div className="small gold">Temporada completada.</div>}
          </div>
        </div>
      )}

      {tab === 'table' && (
        <div className="panel scroll">
          <table>
            <thead><tr><th>#</th><th className="l">Equipo</th><th>J</th><th>G</th><th>E</th><th>P</th><th>TF</th><th>TC</th><th>DT</th><th>EF</th><th>BO</th><th>BD</th><th>PTS</th></tr></thead>
            <tbody>
              {table.map((r, i) => {
                const t = teamById(pack, r.teamId);
                return (
                  <tr key={r.teamId} className={r.teamId === me.teamId ? 'me' : ''}>
                    <td>{i + 1}</td><td className="l">{teamLabel(t)}</td><td>{r.J}</td><td>{r.G}</td><td>{r.E}</td><td>{r.P}</td>
                    <td>{r.TF}</td><td>{r.TC}</td><td>{r.TF - r.TC}</td><td>{r.EF}</td><td>{r.BO}</td><td>{r.BD}</td><td><b className="gold">{r.PTS}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="small muted" style={{ marginTop: 6 }}>4 pts victoria · 2 empate · +1 bonus ofensivo (4+ ensayos) · +1 bonus defensivo (perder por 7 o menos).</div>
          <div className="small muted" style={{ marginTop: 4 }}>
            La liga del juego empieza desde cero. Cómo juega cada rival solo lo sabe Emma: lo cuenta en la previa y en el descanso.
          </div>
        </div>
      )}

      {tab === 'calendar' && (
        <div className="panel scroll">
          <Calendar pack={pack} save={save} me={me.teamId} />
        </div>
      )}

      {tab === 'roster' && <RosterEditor pack={pack} save={save} teamId={me.teamId} onReloadPack={props.onReloadPack} onToast={props.onToast} />}

      {tab === 'club' && (
        <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
          <div className="panel col" style={{ flex: '0 0 40%' }}>
            <div className="row"><Crest team={me} big /><div className="col"><h2>{me.name}</h2><span className="muted small">{me.city}</span></div></div>
            <div className="small">Estadio: <b className="gold">{me.stadium}</b></div>
            <div className="row small">Kit 1 <KitSwatch kit={kitOf(me, 'home')} /> Kit 2 <KitSwatch kit={kitOf(me, 'away')} /></div>
            <div className="small muted">Partida guardada: {new Date(save.updatedAt).toLocaleString('es-ES')}</div>
          </div>
          <div className="panel col grow scroll">
            {pack.meta.id === 'custom' ? (
              <TeamEditor pack={pack} onReloadPack={props.onReloadPack} onToast={props.onToast} />
            ) : (
              <>
                <h3>Rivales</h3>
                {pack.teams.filter((t) => t.teamId !== me.teamId).map((t) => (
                  <div key={t.teamId} className="list-item"><Crest team={t} /><span className="grow">{teamLabel(t)}</span><span className="small muted">{t.stadium}</span><span className="gold small">IA {t.aiLevel ?? '-'}</span></div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NextMatch({ pack, f, me, onPlay, onSim }: { pack: Pack; f: Fixture; me: string; onPlay: () => void; onSim: () => void }) {
  const h = teamById(pack, f.homeTeamId)!, a = teamById(pack, f.awayTeamId)!;
  const home = h.teamId === me;
  const meT = home ? h : a;
  return (
    <>
      <div className="small gold">JORNADA {f.round} · {formatDate(f.date, f.time)}</div>
      <div className="row center" style={{ gap: 16 }}>
        <div className="col center"><Crest team={h} big /><b>{h.shortName || h.name}</b></div>
        <div className="huge pink">VS</div>
        <div className="col center"><Crest team={a} big /><b>{a.shortName || a.name}</b></div>
      </div>
      <div className="small muted">{f.venue} · {home ? 'Local' : 'Visitante'}</div>
      <div className="row small">Equipación: <KitSwatch kit={kitOf(meT, home ? 'home' : 'away')} /> {home ? 'Kit 1' : 'Kit 2'}</div>
      <div className="row">
        <button className="green" style={{ minWidth: 140 }} onClick={() => { sfx.click(); onPlay(); }}>Jugar</button>
        <button className="dark" onClick={onSim}>Simular</button>
      </div>
    </>
  );
}

function MiniTable({ pack, rows, me }: { pack: Pack; rows: ReturnType<typeof standings>; me: string }) {
  return (
    <table>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.teamId} className={r.teamId === me ? 'me' : ''}>
            <td>{i + 1}</td><td className="l">{teamById(pack, r.teamId)?.shortName}</td><td>{r.J}</td><td><b>{r.PTS}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Calendar({ pack, save, me }: { pack: Pack; save: SeasonSave; me: string }) {
  const fx = fixturesWithResults(pack, save);
  const rounds = [...new Set(fx.map((f) => f.round))];
  return (
    <div className="col">
      {rounds.map((r) => (
        <div key={r}>
          <h3>Jornada {r}</h3>
          <table>
            <tbody>
              {fx.filter((f) => f.round === r).map((f) => {
                const mine = f.homeTeamId === me || f.awayTeamId === me;
                if (f.bye) return <tr key={f.id} className={mine ? 'me' : ''}><td className="l muted" colSpan={4}>Descansa: {teamLabel(teamById(pack, f.homeTeamId))}</td></tr>;
                return (
                  <tr key={f.id} className={mine ? 'me' : ''}>
                    <td className="l small muted">{formatDate(f.date, f.time)}</td>
                    <td className="l">{teamLabel(teamById(pack, f.homeTeamId))}</td>
                    <td><b className="gold">{f.result ? `${f.result.homeScore} - ${f.result.awayScore}` : 'vs'}</b></td>
                    <td className="l">{teamLabel(teamById(pack, f.awayTeamId))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
