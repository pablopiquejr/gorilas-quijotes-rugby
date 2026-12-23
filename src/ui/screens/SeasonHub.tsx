import { useMemo, useState } from 'react';
import type { CampaignGoal, CampaignState, Fixture, KoStage, Pack, SeasonSave, Settings, Team } from '../../data/types';
import { DIVISIONS, GROWTH_PER_SEASON, campaignGrowth, finaleTitle, outcomeText, seasonLabel } from '../../season/campaign';
import type { CineKind } from './Cinematic';
import { kitOf } from '../../data/types';
import { applyAfterMatch, matchdayXV } from '../../season/fatigue';
import { KO_LABEL, cupFormat, cupOutcome, isKo, koWinnerId, madridFormat, statsWindow, tableKeys, myTableKey, type TableKey } from '../../season/season';
import { allFixtures, fixturesWithResults, forceWin, formatDate, nextFixture, recordAndAdvance, seasonFinished, simulateScore, skipByeRounds, standings, teamById, teamLabel, teamLevel, seedFor } from '../../season/season';
import { Crest, KitSwatch } from '../common';
import { displayName } from '../../data/positions';
import { RosterEditor } from './RosterEditor';
import { TeamEditor } from './TeamEditor';
import { sfx } from '../../game/audio';
import { setTutorialSeen, tutorialSeen } from '../../save/storage';

type Tab = 'match' | 'table' | 'calendar' | 'roster' | 'club';

/**
 * Simula el partido de los nuestros con la alineación guardada (la que se acaba de elegir): resultado, avance de la
 * temporada y lesiones de quien ya iba quemado. Devuelve la temporada nueva y el aviso para enseñar.
 */
export function simulateFixture(pack: Pack, save: SeasonSave, f: Fixture, settings: Settings): { save: SeasonSave; msg: string } {
  const meId = save.controlledTeamId;
  const home = f.homeTeamId === meId;
  // el rival, con lo que suma su categoría por detrás (en 2ª y 1ª, y la selección de la final)
  const oid = home ? f.awayTeamId! : f.homeTeamId;
  const lu = teamLevel(pack, meId), lo = teamLevel(pack, oid, settings) + (pack.teams.find((t) => t.teamId === oid)?.gap ?? 0);
  const r0 = simulateScore(home ? lu : lo, home ? lo : lu, seedFor(save.createdAt, f.id, 'sim'));
  const r = save.campaign?.peaceful ? forceWin(r0, home) : r0;
  const s = { ...save, fixtures: { ...save.fixtures } };
  const xv = matchdayXV(pack, save);
  recordAndAdvance(pack, s, f.id, r, settings);
  skipByeRounds(pack, s, settings);
  const inj = applyAfterMatch(pack, s, xv).map(displayName);
  s.lastInjured = inj;
  const fr = s.fixtures[f.id] ?? r; // en una eliminatoria, con la prórroga si hubo empate
  return { save: s, msg: `Resultado: ${fr.homeScore} - ${fr.awayScore}${fr.decider === 'extra' ? ' (tras prórroga)' : ''}` + (inj.length ? ` · Lesionados: ${inj.join(', ')}` : '') };
}

export function SeasonHub(props: {
  pack: Pack; save: SeasonSave; settings: Settings;
  onSettings?: (s: Settings) => void;
  onSave: (s: SeasonSave) => void; onReloadPack: () => Promise<Pack>;
  onPlay: (f: Fixture) => void;
  /** Simular: abre la alineación y, al confirmarla, se simula con ella (simulateFixture). */
  onSimulate: (f: Fixture) => void;
  onMenu: () => void; onNewSeason: () => void; onToast: (s: string) => void;
  onNewCampaign?: () => void; onCinematic?: (k: CineKind) => void; onTutorial?: () => void;
}) {
  const { pack, save, settings } = props;
  const [tab, setTab] = useState<Tab>('match');
  const me = teamById(pack, save.controlledTeamId)!;
  const next = nextFixture(pack, save);
  const keys = useMemo(() => tableKeys(pack, save), [pack, save]);
  const myKey = useMemo(() => myTableKey(pack, save), [pack, save]);
  const [keyIdx, setKeyIdx] = useState<number | null>(null);
  const shownKey: TableKey = (keyIdx != null && keys[keyIdx]) || myKey;
  const table = useMemo(() => standings(pack, save, myKey), [pack, save, myKey]);
  const shown = useMemo(() => standings(pack, save, shownKey), [pack, save, shownKey]);
  const finished = seasonFinished(pack, save);
  const myPos = table.findIndex((r) => r.teamId === me.teamId) + 1;
  const fm = madridFormat(pack);
  const cup = cupFormat(pack);
  const inAsc = myKey.stage === 'ASC';
  const camp = save.campaign;
  // Tutorial: se ofrece una vez, antes del primer partido de la temporada (luego queda en el menú)
  const [askTut, setAskTut] = useState(() => !!props.onTutorial && !tutorialSeen()
    && !allFixtures(pack, save).some((f) => !f.bye && (f.homeTeamId === save.controlledTeamId || f.awayTeamId === save.controlledTeamId) && !!save.fixtures[f.id]));
  const chooseGoal = (goal: CampaignGoal) => {
    sfx.click();
    props.onSave({ ...save, campaign: { ...camp!, goal, goalChosen: true } });
    // temporada reducida: partidos cortos (2' por parte) y ataque rival a x3 (se puede cambiar en Ajustes)
    if (goal === 'reducida' && props.onSettings) {
      props.onSettings({ ...settings, matchLength: 'corta', defenseFast: true });
      props.onToast("Reducida: partidos de 2' por parte y ataque rival a x3 (se cambia en Ajustes)");
    }
  };

  const togglePeaceful = () => {
    sfx.click();
    props.onSave({ ...save, campaign: { ...camp!, peaceful: !camp!.peaceful } });
  };

  // simular: primero se elige la alineación (como para jugarlo), para poder dar descanso y no quemar a nadie
  const simulate = (f: Fixture) => { sfx.click(); props.onSimulate(f); };

  return (
    <div className="screen">
      <div className="row between">
        <div className="row">
          <Crest team={me} />
          <div className="col" style={{ gap: 0 }}>
            <h2>{me.name}</h2>
            <span className="small muted">{fm ? (pack.meta.competition || '').replace(/ - Grupo [A-Z]$/, '') : pack.meta.competition} · {pack.meta.season} · {next && isKo(next) ? KO_LABEL[next.stage as KoStage] : <>{fm || cup ? myKey.label + ' · ' : ''}{myPos}º</>}{camp?.peaceful ? ' · Modo pacífico' : ''}</span>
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
            {next?.special && <div className="gold small">¡La Selección Española viene a Yuncos a jugar contra los Gorilas!</div>}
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
            {!next && camp && (
              <div className="col center" style={{ gap: 8 }}>
                <CampaignEnd pack={pack} c={camp} me={me} onNewSeason={props.onNewSeason} onNewCampaign={props.onNewCampaign} onCinematic={props.onCinematic} />
              </div>
            )}
            {next || camp ? null : (
              <div className="col center" style={{ gap: 8 }}>
                <h2 className="gold">{cup ? '¡Torneo terminado!' : '¡Temporada terminada!'}</h2>
                {cup ? (() => {
                  const o = cupOutcome(pack, save);
                  return (
                    <>
                      <div>Campeón: <b className="pink">{teamLabel(teamById(pack, o.champion))}</b></div>
                      <div className={o.won ? 'gold' : ''}>{me.shortName || me.name}: <b>{o.text}</b></div>
                    </>
                  );
                })() : fm && save.phase2 ? (() => {
                  const asc = standings(pack, save, { stage: 'ASC', group: 'ASC', label: '' });
                  const up = asc.slice(0, fm.ascend).map((r) => teamById(pack, r.teamId)?.shortName).join(' y ');
                  const iUp = inAsc && myPos <= fm.ascend;
                  return (
                    <>
                      <div>Campeón: <b className="pink">{teamLabel(teamById(pack, asc[0].teamId))}</b></div>
                      <div className="small">Ascienden: <b className="gold">{up}</b></div>
                      <div>{me.shortName || me.name}: {myPos}º del {myKey.label} con {table[myPos - 1].PTS} puntos</div>
                      <div className={iUp ? 'gold' : 'muted'}>{iUp ? `¡ASCENSO! ${me.shortName || me.name} sube de categoría.` : inAsc ? 'Esta vez no hubo ascenso. El año que viene.' : 'Temporada en el Grupo Permanencia.'}</div>
                    </>
                  );
                })() : (
                  <>
                    <div>Campeón: <b className="pink">{teamLabel(teamById(pack, table[0].teamId))}</b></div>
                    <div>{me.shortName || me.name}: {myPos}º con {table[myPos - 1].PTS} puntos</div>
                  </>
                )}
                <button className="green" onClick={props.onNewSeason}>{cup ? 'Jugarlo otra vez' : 'Nueva temporada'}</button>
              </div>
            )}
          </div>
          <div className="panel col scroll" style={{ flex: '0 0 34%' }}>
            <h3>{fm || cup ? myKey.label : 'Clasificación'}</h3>
            <MiniTable pack={pack} rows={table.slice(0, 10)} me={me.teamId} cut={fm ? (myKey.stage === 'P1' ? fm.promoteTop : myKey.stage === 'ASC' ? fm.ascend : 0) : cup ? cup.advance : 0} />
            {cup && (save.phase2?.length ?? 0) > 0 && <KoBracket pack={pack} save={save} me={me.teamId} compact />}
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
          {camp && !camp.finale && (
            <div className="row" style={{ alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <button className={(camp.peaceful ? 'green' : 'dark') + ' sm'} onClick={togglePeaceful}>Modo pacífico: {camp.peaceful ? 'SÍ' : 'NO'}</button>
              <span className="small muted">Simulando se gana siempre y jugando es casi imposible perder.</span>
            </div>
          )}
          {cup && (save.phase2?.length ?? 0) > 0 && <KoBracket pack={pack} save={save} me={me.teamId} />}
          {keys.length > 1 && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
              {keys.map((k, i) => (
                <button key={k.label} className={'sm ' + (k.label === shownKey.label ? 'gold' : 'dark')} onClick={() => { sfx.click(); setKeyIdx(i); }}>{k.label}</button>
              ))}
            </div>
          )}
          <table>
            <thead><tr><th>#</th><th className="l">Equipo</th><th>J</th><th>G</th><th>E</th><th>P</th><th>TF</th><th>TC</th><th>DT</th><th>EF</th><th>BO</th><th>BD</th><th>PTS</th></tr></thead>
            <tbody>
              {shown.map((r, i) => {
                const t = teamById(pack, r.teamId);
                const cut = fm ? (shownKey.stage === 'P1' && i === fm.promoteTop) || (shownKey.stage === 'ASC' && i === fm.ascend) : !!cup && i === cup.advance;
                return (
                  <tr key={r.teamId} className={(r.teamId === me.teamId ? 'me' : '') + (cut ? ' cut' : '')}>
                    <td>{i + 1}</td><td className="l"><Crest team={t} small />{teamLabel(t)}</td><td>{r.J}</td><td>{r.G}</td><td>{r.E}</td><td>{r.P}</td>
                    <td>{r.TF}</td><td>{r.TC}</td><td>{r.TF - r.TC}</td><td>{r.EF}</td><td>{r.BO}</td><td>{r.BD}</td><td><b className="gold">{r.PTS}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {fm && (
            <div className="small muted" style={{ marginTop: 6 }}>
              Formato Madrid: 1ª fase a una vuelta en dos grupos. Los {fm.promoteTop} primeros de cada grupo pasan al Grupo Ascenso y el resto al Grupo Permanencia (2ª fase a una vuelta, puntos a cero). Suben los {fm.ascend} primeros del Grupo Ascenso{camp && DIVISIONS[camp.division].down ? ` y bajan los ${DIVISIONS[camp.division].down} últimos del Grupo Permanencia` : ''}. Los niveles de los rivales salen de las clasificaciones reales de diciembre.
            </div>
          )}
          {cup && (
            <div className="small muted" style={{ marginTop: 6 }}>
              Pasan a las eliminatorias los {cup.advance} primeros de cada grupo{cup.bestThirds ? ` y los ${cup.bestThirds} mejores terceros` : ''}. El cuadro se arma por la clasificación de la fase de grupos, sin cruces del mismo grupo en la primera ronda. Eliminatorias a partido único: si hay empate, prórroga.
            </div>
          )}
          {pack.meta.notes?.map((n, i) => <div key={i} className="small muted" style={{ marginTop: 4 }}>{n}</div>)}
          {camp && camp.division === 1 && (
            <div className="small muted" style={{ marginTop: 6 }}>
              1ª División: liga a doble vuelta. El campeón es lo máximo (a DH B y DH no subimos: somos un equipo social). Bajan los 2 últimos.
            </div>
          )}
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
                {pack.teams.filter((t) => t.teamId !== me.teamId && !t.guest).map((t) => (
                  <div key={t.teamId} className="list-item"><Crest team={t} /><span className="grow">{teamLabel(t)}</span><span className="small muted">{t.stadium}</span>{t.group && <span className="gold small">Grupo {t.group}</span>}</div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
      {askTut && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ maxWidth: 520, gap: 8 }}>
            <h2>Antes de empezar: tutorial</h2>
            <div className="small">Un entrenamiento contra quince Pollos con Pollo de árbitro. Te explica cada cosa (moverte, pases, patadas, placajes, rucks, melés, touches y palos) y luego jugáis un partido abierto.</div>
            <div className="small muted">Dura unos minutos y se puede saltar en cualquier momento. Siempre está en el menú, en «Tutorial».</div>
            <div className="row">
              <button className="green grow" onClick={() => { sfx.click(); setAskTut(false); props.onTutorial?.(); }}>Hacer el tutorial</button>
              <button className="dark grow" onClick={() => { sfx.click(); setTutorialSeen('skipped'); setAskTut(false); }}>Saltar</button>
            </div>
          </div>
        </div>
      )}
      {!askTut && camp && !camp.goalChosen && !camp.result && !camp.finale && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ maxWidth: 540, gap: 8 }}>
            <h2>Temporada {seasonLabel(camp.year)} · {DIVISIONS[camp.division].name}</h2>
            <div className="small">¿Qué campaña quieres jugar? Lo eliges al empezar cada temporada.</div>
            <div className="row" style={{ alignItems: 'stretch' }}>
              <button className={(camp.goal === 'realista' ? 'green' : 'dark') + ' grow'} onClick={() => chooseGoal('realista')}>
                Realista<br /><span className="small">Acaba al ser campeón de 1ª División</span>
              </button>
              <button className={(camp.goal === 'reducida' ? 'green' : 'dark') + ' grow'} onClick={() => chooseGoal('reducida')}>
                Reducida<br /><span className="small">{camp.division === 1 ? 'En 1ª también acaba al ser campeón' : 'Acaba al ascender'}</span>
              </button>
            </div>
            <div className="row" style={{ alignItems: 'center' }}>
              <button className={(camp.peaceful ? 'green' : 'dark') + ' sm'} onClick={togglePeaceful}>Modo pacífico: {camp.peaceful ? 'SÍ' : 'NO'}</button>
              <span className="small">Simulando ganas todos los partidos y jugando es casi imposible perder: para que todo el mundo vea el final.</span>
            </div>
            <div className="small muted">En las dos, al final os espera una sorpresa. Por encima de 1ª no subimos: ni DH B ni DH, que somos un equipo social.</div>
            {campaignGrowth(camp) > 0 && <div className="small lime">Los Gorilas llevan +{campaignGrowth(camp).toFixed(1)} de media por las temporadas jugadas (ninguna estadística pasa de 10).</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Fin de temporada en la campaña: ascensos y descensos, o el final (copa, España y asado). */
function CampaignEnd({ pack, c, me, onNewSeason, onNewCampaign, onCinematic }: {
  pack: Pack; c: CampaignState; me: Team; onNewSeason: () => void; onNewCampaign?: () => void; onCinematic?: (k: CineKind) => void;
}) {
  const r = c.result;
  const name = me.shortName || me.name;
  if (!r) return <div className="muted">Temporada terminada.</div>;
  const short = (ids: string[]) => ids.map((id) => teamById(pack, id)?.shortName || id).join(' y ');
  const stage = c.finale?.stage;
  if (stage === 'done') {
    return (
      <>
        <h2 className="gold">¡CAMPAÑA COMPLETADA!</h2>
        <div className="small">{c.finale!.reason === 'champion' ? 'Campeones de 1ª División' : 'Ascenso conseguido'}, la Selección Española en Yuncos y asado con ellos. Somos un equipo social.</div>
        <table className="small">
          <tbody>
            {[...c.past, { season: seasonLabel(c.year), division: c.division, pos: r.pos, table: r.table, points: r.points, outcome: r.outcome }].map((p) => (
              <tr key={p.season + p.division}><td className="l">{p.season}</td><td className="l">{DIVISIONS[p.division].name}</td><td>{p.pos}º</td><td className="l muted">{p.table}</td><td className={p.outcome === 'down' ? 'red' : p.outcome === 'stay' ? '' : 'gold'}>{outcomeText[p.outcome]}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <button className="dark sm" onClick={() => onCinematic?.('cup')}>Ver la copa</button>
          <button className="dark sm" onClick={() => onCinematic?.('asado')}>Ver el asado</button>
        </div>
        <button className="green" onClick={() => { if (confirm('¿Empezar una campaña nueva desde 3ª Regional? Los Gorilas vuelven a su nivel inicial; la plantilla editada y las alineaciones se conservan.')) onNewCampaign?.(); }}>Nueva campaña</button>
      </>
    );
  }
  if (stage === 'cup') {
    const t = finaleTitle(c);
    return (
      <>
        <h2 className="gold">{t.title}</h2>
        <div className="small">{t.sub}</div>
        <button className="green" onClick={() => onCinematic?.('cup')}>¡A celebrarlo!</button>
      </>
    );
  }
  if (stage === 'asado') {
    return (
      <>
        <h2 className="gold">Partido contra España jugado</h2>
        <button className="green" onClick={() => onCinematic?.('asado')}>Al tercer tiempo</button>
      </>
    );
  }
  const nextDiv = DIVISIONS[r.next];
  const msg = r.outcome === 'up' ? `¡ASCENSO! ${name} sube a ${nextDiv.name}.` : r.outcome === 'down' ? `Descenso: ${name} baja a ${nextDiv.name}.` : `${name} sigue en ${nextDiv.name}.`;
  return (
    <>
      <h2 className="gold">¡Temporada terminada!</h2>
      <div>Campeón: <b className="pink">{teamLabel(teamById(pack, r.champion))}</b></div>
      {r.up.length > 0 && <div className="small">Suben: <b className="gold">{short(r.up)}</b></div>}
      {r.down.length > 0 && <div className="small">Bajan: <b className="red">{short(r.down)}</b></div>}
      <div>{name}: {r.pos}º del {r.table} con {r.points} puntos</div>
      <div className={r.outcome === 'up' ? 'gold' : r.outcome === 'down' ? 'red' : 'muted'}>{msg}</div>
      <div className="small muted">Próxima temporada: {nextDiv.name} · {seasonLabel(c.year + 1)}</div>
      <div className="small lime" style={{ textAlign: 'center' }}>Los Gorilas mejoran: +{GROWTH_PER_SEASON.toFixed(1)} de media cada jugador para la próxima temporada (en total +{(campaignGrowth(c) + GROWTH_PER_SEASON).toFixed(1)}; ninguna estadística pasa de 10).</div>
      <button className="green" onClick={onNewSeason}>Nueva temporada</button>
    </>
  );
}

function NextMatch({ pack, f, me, onPlay, onSim }: { pack: Pack; f: Fixture; me: string; onPlay: () => void; onSim: () => void }) {
  const h = teamById(pack, f.homeTeamId)!, a = teamById(pack, f.awayTeamId)!;
  const home = h.teamId === me;
  const meT = home ? h : a;
  return (
    <>
      <div className="small gold">{f.special ? 'PARTIDO ESPECIAL' : isKo(f) ? KO_LABEL[f.stage as KoStage].toUpperCase() : `${stageLabel(f)}JORNADA ${f.round}`} · {formatDate(f.date, f.time)}</div>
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

function stageLabel(f: Fixture) {
  if (f.stage === 'POOL') return `GRUPO ${f.group} · `;
  return f.stage === 'ASC' ? '2ª FASE · ASCENSO · ' : f.stage === 'PER' ? '2ª FASE · PERMANENCIA · ' : '';
}

const KO_ORDER: KoStage[] = ['R16', 'QF', 'SF', 'F', '3P'];
/** Cuadro de eliminatorias: una columna por ronda; en dorado el que pasa. compact: solo la última ronda. */
function KoBracket({ pack, save, me, compact = false }: { pack: Pack; save: SeasonSave; me: string; compact?: boolean }) {
  const ko = save.phase2 ?? [];
  let stages = KO_ORDER.filter((st) => ko.some((f) => f.stage === st));
  if (compact) stages = stages.filter((st) => st !== '3P').slice(-1);
  return (
    <div className="col" style={{ gap: 4, margin: compact ? '6px 0 0' : '0 0 8px' }}>
      <h3>{compact ? KO_LABEL[stages[0]] : 'Eliminatorias'}</h3>
      <div className={compact ? 'col' : 'ko-grid'} style={compact ? { gap: 4 } : undefined}>
        {stages.map((st) => (
          <div key={st} className="col ko-col">
            {!compact && <div className="small gold">{KO_LABEL[st]}</div>}
            {ko.filter((f) => f.stage === st).map((f) => {
              const r = save.fixtures[f.id];
              const w = koWinnerId(f, r);
              const side = (id: string, sc: number | undefined) => {
                const t = teamById(pack, id);
                return (
                  <div className={'ko-team' + (w === id ? ' win' : '') + (id === me ? ' me' : '')}>
                    <Crest team={t} small /><span className="grow">{t?.shortName || t?.name}</span><b>{sc ?? ''}</b>
                  </div>
                );
              };
              return (
                <div key={f.id} className="ko-match">
                  {side(f.homeTeamId, r?.homeScore)}
                  {side(f.awayTeamId!, r?.awayScore)}
                  {r?.decider === 'extra' && <div className="small muted">tras prórroga</div>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniTable({ pack, rows, me, cut = 0 }: { pack: Pack; rows: ReturnType<typeof standings>; me: string; cut?: number }) {
  return (
    <table>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.teamId} className={(r.teamId === me ? 'me' : '') + (cut && i === cut ? ' cut' : '')}>
            <td>{i + 1}</td><td className="l">{teamById(pack, r.teamId)?.shortName}</td><td>{r.J}</td><td><b>{r.PTS}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Calendar({ pack, save, me }: { pack: Pack; save: SeasonSave; me: string }) {
  const all = fixturesWithResults(pack, save);
  // Solo el grupo en el que juega el equipo en cada fase.
  const myGroups = new Set(all.filter((f) => f.homeTeamId === me || f.awayTeamId === me).map((f) => `${f.stage}|${f.group}`));
  const fx = all.filter((f) => !f.group || myGroups.has(`${f.stage}|${f.group}`));
  const rounds = [...new Set(fx.map((f) => f.round))];
  return (
    <div className="col">
      {rounds.map((r) => (
        <div key={r}>
          {(() => {
            const f0 = fx.find((f) => f.round === r)!;
            return <h3>{f0.special ? 'Partido especial' : isKo(f0) ? KO_LABEL[f0.stage as KoStage] : `${stageLabel(f0)}Jornada ${r}`}</h3>;
          })()}
          <table>
            <tbody>
              {fx.filter((f) => f.round === r).map((f) => {
                const mine = f.homeTeamId === me || f.awayTeamId === me;
                if (f.bye) return <tr key={f.id} className={mine ? 'me' : ''}><td className="l muted" colSpan={4}>Descansa: {teamLabel(teamById(pack, f.homeTeamId))}</td></tr>;
                return (
                  <tr key={f.id} className={mine ? 'me' : ''}>
                    <td className="l small muted">{formatDate(f.date, f.time)}</td>
                    <td className="l"><Crest team={teamById(pack, f.homeTeamId)} small />{teamLabel(teamById(pack, f.homeTeamId))}</td>
                    <td><b className="gold">{f.result ? `${f.result.homeScore} - ${f.result.awayScore}${f.result.decider === 'extra' ? ' (pr.)' : ''}` : 'vs'}</b></td>
                    <td className="l"><Crest team={teamById(pack, f.awayTeamId)} small />{teamLabel(teamById(pack, f.awayTeamId))}</td>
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
