import { useEffect, useRef, useState } from 'react';
import type { Fixture, KoStage, MatchResult, MatchStats, Pack, SeasonSave, Settings } from '../../data/types';
import { kitOf } from '../../data/types';
import { spareKit } from '../../data/kits';
import { Match } from '../../game/Match';
import { GameHost } from '../../game/GameHost';
import { fitViewTo, resetViewWidth } from '../../game/constants';
import type { MatchSetup } from './PreMatch';
import { KO_LABEL, cupFormat, isKo, koWinnerId, recordAndAdvance, resolveKoDraw, seedFor, skipByeRounds, teamById } from '../../season/season';
import { applyAfterMatch } from '../../season/fatigue';
import { displayName } from '../../data/positions';
import { autoPause, goFullscreen, loadGameFont } from '../common';
import { crowd, sfx } from '../../game/audio';
import { coachTalk } from '../../game/coach';

type Overlay = null | 'pause' | 'halftime' | 'fulltime';

export function MatchScreen({ pack, save, fixture, setup, settings, onSettings, onDone, quick = false }: {
  pack: Pack; save: SeasonSave; fixture: Fixture; setup: MatchSetup; settings: Settings;
  onSettings: (s: Settings) => void; onDone: (s: SeasonSave | null) => void;
  /** Partido rápido: amistoso suelto, sin tabla ni eliminatoria. */
  quick?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<GameHost | null>(null);
  const matchRef = useRef<Match | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  /** El partido no ha podido arrancar: se dice por qué, en vez de dejar la pantalla parada. */
  const [failed, setFailed] = useState<string | null>(null);
  const [, force] = useState(0);
  const savedRef = useRef(false);

  const me = teamById(pack, save.controlledTeamId)!;
  const home = fixture.homeTeamId === me.teamId;
  const opp = teamById(pack, home ? fixture.awayTeamId : fixture.homeTeamId)!;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadGameFont();
      if (cancelled || !canvasRef.current) return;
      // ancho de la vista según la pantalla (antes de crear el partido: botones y cámara lo usan)
      { const r = canvasRef.current.getBoundingClientRect(); fitViewTo(r.width, r.height); }
      const m = new Match({
        userTeam: me, oppTeam: opp,
        userXV: setup.userXV, userBench: setup.userBench, oppXV: setup.oppXV, oppBench: setup.oppBench,
        userKit: kitOf(me, setup.userKit), kitsChosen: true,
        oppKit: setup.oppKit === 'spare' ? spareKit(kitOf(me, setup.userKit), kitOf(opp, 'home'), kitOf(opp, 'away')) : kitOf(opp, setup.oppKit),
        userIsHome: home, kickerId: setup.kickerId, oppLevel: setup.oppLevel, gap: setup.gap, settings, seed: setup.seed,
        venue: fixture.venue || '', weather: setup.weather, allUserRoster: pack.roster.filter((p) => p.teamId === me.teamId),
      });
      m.onEvent = (e) => {
        if (e.type === 'pause') setOverlay('pause');
        if (e.type === 'halftime') { m.paused = true; setOverlay('halftime'); }
        if (e.type === 'fulltime') { m.paused = true; setOverlay('fulltime'); }
      };
      matchRef.current = m;
      (window as unknown as { __match?: Match }).__match = m;
      const host = new GameHost(canvasRef.current, m);
      hostRef.current = host;
      host.start();
      m.start(setup.receiver);
      force((x) => x + 1);
    })().catch((e) => { console.error(e); setFailed((e as Error)?.message || String(e)); });
    return () => { cancelled = true; hostRef.current?.stop(); crowd.stop(); resetViewWidth(); };
  }, []);

  const m = matchRef.current;

  // ruido de grada: se calla en la pausa, el descanso y el final; vuelve al reanudar
  useEffect(() => {
    const mm = matchRef.current;
    if (!mm) return;
    if (overlay) crowd.stop(); else crowd.start(mm.crowdSize, mm.crowdKind);
  }, [overlay]);

  // se sale de la app (llamada, otra app, bloqueo) o se gira el móvil en vertical: el partido se para en la pausa, en vez
  // de seguir a ciegas (y sin grada sonando de fondo)
  useEffect(() => autoPause(() => matchRef.current, () => setOverlay((o) => o ?? 'pause')), []);

  const resume = () => { if (m) { m.paused = false; setOverlay(null); goFullscreen(); sfx.click(); } };

  /** Resultado a los 80 minutos, en el orden local-visitante del calendario. */
  const rawResult = (mm: Match): MatchResult => home
    ? { homeScore: mm.score[0], awayScore: mm.score[1], homeTries: mm.stats.tries[0], awayTries: mm.stats.tries[1] }
    : { homeScore: mm.score[1], awayScore: mm.score[0], homeTries: mm.stats.tries[1], awayTries: mm.stats.tries[0] };

  const finishAndSave = () => {
    if (!m || savedRef.current) return null;
    savedRef.current = true;
    const result = rawResult(m);
    const s: SeasonSave = { ...save, fixtures: { ...save.fixtures }, history: [...save.history] };
    recordAndAdvance(pack, s, fixture.id, result, settings);
    skipByeRounds(pack, s, settings);
    s.lastStats = m.stats;
    s.lastInjured = applyAfterMatch(pack, s, setup.userXV.map((p) => p.id)).map(displayName);
    s.history.push({ fixtureId: fixture.id, stats: m.stats, for: m.score[0], against: m.score[1] });
    return s;
  };

  const tablePoints = (st: MatchStats, f: number, a: number) => {
    let p = f > a ? 4 : f === a ? 2 : 0;
    const bo = st.tries[0] >= 4 ? 1 : 0;
    const bd = f < a && a - f <= 7 ? 1 : 0;
    return { p: p + bo + bd, bo, bd };
  };

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000' }}>
      <div className="match-wrap"><canvas ref={canvasRef} className="game" /></div>
      {failed && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ maxWidth: 420 }}>
            <h2 className="red">El partido no arranca</h2>
            <div className="small">Tu navegador ha dado este error: <b>{failed}</b></div>
            <div className="small muted">Prueba a recargar la página o a usar Chrome, Edge o Safari al día.</div>
            <div className="row">
              <button className="green grow" onClick={() => location.reload()}>Recargar</button>
              <button className="dark grow" onClick={() => onDone(null)}>Volver</button>
            </div>
          </div>
        </div>
      )}
      {m && overlay === 'pause' && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ minWidth: 280 }}>
            <h2>Pausa</h2>
            <div className="gold">{me.teamId} {m.score[0]} - {m.score[1]} {opp.teamId}</div>
            <button className="green" onClick={resume}>Reanudar</button>
            <div className="row">
              <button className="dark grow sm" onClick={() => onSettings({ ...settings, sound: !settings.sound })}>Sonido: {settings.sound ? 'Sí' : 'No'}</button>
            </div>
            {m.pollo && !m.polloGone && (
              <div className="col" style={{ gap: 2 }}>
                <button className="gold" onClick={() => { m.shutPollo(); resume(); }}>Que Pollo cierre la boca</button>
                {/* lo que cuesta, antes de tocarlo: en el campo es una roja y se juega con 14 */}
                <div className="small muted" style={{ textAlign: 'center' }}>
                  {m.polloWhere === 'campo' ? 'Está jugando: le sacan roja y os quedáis con 14' : m.polloWhere === 'grada' ? 'Está en la grada: se va al bar' : 'Está en el banquillo: se va a casa'}
                </div>
              </div>
            )}
            <button className="dark" onClick={() => { if (confirm('¿Simular el resto del partido?')) { m.simulateRest(); setOverlay('fulltime'); } }}>Simular resto</button>
            <button className="red" onClick={() => { if (confirm('¿Abandonar? El partido no contará.')) onDone(null); }}>Abandonar</button>
          </div>
        </div>
      )}
      {m && overlay === 'halftime' && (
        <div className="overlay">
          <div className="panel pinkb ov-split">
            <div className="col">
              <h2>Descanso</h2>
              <div className="big gold">{me.teamId} {m.score[0]} - {m.score[1]} {opp.teamId}</div>
              {m.coach && <div className="small muted">Charla del míster</div>}
              <button className="green" onClick={() => { m.paused = false; setOverlay(null); m.startSecondHalf(); goFullscreen(); }}>2ª Parte</button>
            </div>
            {m.coach ? (() => {
              const talk = coachTalk(m);
              return (
                <div className="col coach-talk">
                  <h3>Emma, el míster</h3>
                  <div className="small"><i>«{talk.intro}»</i></div>
                  <div className="small lime"><b>Lo que hacemos bien</b></div>
                  {talk.good.map((t, i) => <div key={'g' + i} className="small">✔ {t}</div>)}
                  <div className="small red"><b>Lo que hay que mejorar</b></div>
                  {talk.bad.map((t, i) => <div key={'b' + i} className="small">✘ {t}</div>)}
                  {talk.players.length > 0 && <div className="small gold"><b>Nuestros jugadores</b></div>}
                  {talk.players.map((t, i) => <div key={'p' + i} className="small">• {t}</div>)}
                  {talk.rival.length > 0 && <div className="small gold"><b>El rival</b></div>}
                  {talk.rival.map((t, i) => <div key={'r' + i} className="small">• {t}</div>)}
                </div>
              );
            })() : <Stats st={m.stats} me={me.teamId} opp={opp.teamId} />}
          </div>
        </div>
      )}
      {m && overlay === 'fulltime' && (() => {
        const tp = tablePoints(m.stats, m.score[0], m.score[1]);
        // eliminatoria: no hay empate; si lo hay a los 80', prórroga (la misma que guarda la temporada)
        const ko = isKo(fixture) && !quick;
        const kr = ko ? resolveKoDraw(pack, fixture, rawResult(m), settings, seedFor(save.createdAt, fixture.id, 'prorroga')) : null;
        const won = kr ? koWinnerId(fixture, kr) === me.teamId : m.score[0] > m.score[1];
        const res = won ? '¡VICTORIA!' : !kr && m.score[0] === m.score[1] ? 'EMPATE' : 'DERROTA';
        const st = fixture.stage as KoStage;
        const NEXT: Partial<Record<KoStage, KoStage>> = { R16: 'QF', QF: 'SF', SF: 'F' };
        const koText = !kr ? '' : st === 'F' ? (won ? '¡CAMPEONES!' : 'Subcampeones')
          : st === '3P' ? (won ? '¡Terceros! Bronce para casa' : 'Cuartos del torneo')
          : won ? `¡A ${KO_LABEL[NEXT[st]!].toLowerCase()}!`
          : st === 'SF' && cupFormat(pack)?.bronze ? 'Toca jugar por el tercer puesto'
          : `Eliminados en ${KO_LABEL[st].toLowerCase()}`;
        return (
          <div className="overlay">
            <div className="panel pinkb ov-split">
              <div className="col">
                <h2 className={won || (!kr && m.score[0] === m.score[1]) ? 'lime' : 'red'}>{res}</h2>
                <div className="big gold">{me.teamId} {m.score[0]} - {m.score[1]} {opp.teamId}</div>
                {kr ? (
                  <>
                    {kr.decider === 'extra' && <div className="small">Empate a los 80'. Prórroga: golpe de castigo de <b className="gold">{won ? me.teamId : opp.teamId}</b> y pasa (+3).</div>}
                    <div className={won ? 'gold' : 'small'}><b>{koText}</b></div>
                  </>
                ) : !quick && (
                  <div className="small">Puntos de clasificación: <b className="gold">{tp.p}</b>{tp.bo ? ' (bonus ofensivo)' : ''}{tp.bd ? ' (bonus defensivo)' : ''}</div>
                )}
                <button className="green" onClick={() => { const s = finishAndSave(); onDone(s); }}>Continuar</button>
              </div>
              <Stats st={m.stats} me={me.teamId} opp={opp.teamId} />
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function Stats({ st, me, opp }: { st: MatchStats; me: string; opp: string }) {
  const top = Object.entries(st.carries).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return (
    <table className="small">
      <thead><tr><th className="l"></th><th>{me}</th><th>{opp}</th></tr></thead>
      <tbody>
        <tr><td className="l">Ensayos</td><td>{st.tries[0]}</td><td>{st.tries[1]}</td></tr>
        <tr><td className="l">Transformaciones</td><td>{st.conversions[0]}</td><td>{st.conversions[1]}</td></tr>
        <tr><td className="l">Golpes / drops</td><td>{st.penalties[0] + st.dropGoals[0]}</td><td>{st.penalties[1] + st.dropGoals[1]}</td></tr>
        <tr><td className="l">Metros ganados</td><td>{Math.round(st.metres)}</td><td>-</td></tr>
        <tr><td className="l">Placajes / robos</td><td>{st.tacklesMade} / {st.turnoversWon}</td><td>-</td></tr>
        <tr><td className="l">Pérdidas</td><td>{st.turnoversLost}</td><td>-</td></tr>
        <tr><td className="l">Melés / touches</td><td>{st.scrumsWon}-{st.scrumsLost} / {st.lineoutsWon}-{st.lineoutsLost}</td><td>-</td></tr>
        {top.length > 0 && <tr><td className="l">Portadores</td><td colSpan={2} className="l">{top.map(([n, v]) => `${n} ${Math.round(v)}m`).join(' · ')}</td></tr>}
      </tbody>
    </table>
  );
}
