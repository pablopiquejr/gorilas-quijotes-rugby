import { useEffect, useRef, useState } from 'react';
import type { Pack, Player, Settings } from '../../data/types';
import { kitOf } from '../../data/types';
import { Match } from '../../game/Match';
import { GameHost } from '../../game/GameHost';
import { LESSON_COUNT, POLLOS_KIT, POLLOS_TEAM, REF_KIT, TutorialDirector, polloLook, pollosXV, refereePlayer } from '../../game/tutorial';
import { autoLineup } from '../../data/positions';
import { loadLineup } from '../../save/storage';
import { goFullscreen } from '../common';
import { crowd, sfx } from '../../game/audio';

type Overlay = null | 'pause' | 'halftime' | 'fulltime';

/**
 * Tutorial: Gorilas contra quince Pollos con Pollo de árbitro. Lecciones mecánica a mecánica y luego
 * partido abierto. «Saltar tutorial» sale en cualquier momento.
 */
export function TutorialScreen({ pack, settings, onSettings, onDone }: {
  pack: Pack; settings: Settings; onSettings: (s: Settings) => void; onDone: (completed: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<GameHost | null>(null);
  const matchRef = useRef<Match | null>(null);
  const dirRef = useRef<TutorialDirector | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [stage, setStage] = useState<{ st: string; li: number }>({ st: 'talk', li: -1 });
  const [, force] = useState(0);
  const doneRef = useRef(false);
  const finish = (completed: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    sfx.click();
    onDone(completed);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try { await Promise.all([document.fonts.load('8px Silkscreen'), document.fonts.load('16px Silkscreen')]); } catch { /* sigue */ }
      if (cancelled || !canvasRef.current) return;
      const me = pack.teams.find((t) => t.teamId === 'GQJ')!;
      const players = pack.roster.filter((p) => p.teamId === 'GQJ');
      const ids = new Set(players.map((p) => p.id));
      const saved = loadLineup(pack.meta.id, 'GQJ');
      const lu = saved && saved.starters.length === 15 && saved.starters.every((id) => !!id && ids.has(id)) ? saved : autoLineup(players);
      const byId = (id: string | null) => players.find((p) => p.id === id);
      const xv = lu.starters.map(byId).filter(Boolean) as Player[];
      const bench = lu.bench.map(byId).filter(Boolean).slice(0, 8) as Player[];
      const look = polloLook(players);
      const m = new Match({
        userTeam: me, oppTeam: POLLOS_TEAM,
        userXV: xv, userBench: bench, oppXV: pollosXV(look), oppBench: [],
        userKit: kitOf(me, 'home'), oppKit: POLLOS_KIT,
        userIsHome: true, kickerId: lu.kicker ?? null, oppLevel: 3,
        settings: { ...settings, matchLength: 'corta', showHints: true },
        seed: (Date.now() & 0xffff) || 7, venue: me.stadium, weather: 'clear', allUserRoster: players,
        referee: { player: refereePlayer(look), kit: REF_KIT },
      });
      const dir = new TutorialDirector(m, { onStage: (st, li) => setStage({ st, li }) });
      m.director = dir;
      m.onEvent = (e) => {
        if (e.type === 'pause') setOverlay('pause');
        if (e.type === 'halftime') { m.paused = true; setOverlay('halftime'); }
        if (e.type === 'fulltime') { m.paused = true; setOverlay('fulltime'); }
      };
      matchRef.current = m;
      dirRef.current = dir;
      (window as unknown as { __match?: Match; __tut?: TutorialDirector }).__match = m;
      (window as unknown as { __tut?: TutorialDirector }).__tut = dir;
      const host = new GameHost(canvasRef.current, m);
      hostRef.current = host;
      host.start();
      dir.begin();
      force((x) => x + 1);
    })();
    return () => { cancelled = true; hostRef.current?.stop(); crowd.stop(); };
  }, []);

  const m = matchRef.current;
  useEffect(() => {
    const mm = matchRef.current;
    if (!mm) return;
    if (overlay) crowd.stop(); else crowd.start(mm.crowdSize);
  }, [overlay]);

  const resume = () => { if (m) { m.paused = false; setOverlay(null); goFullscreen(); sfx.click(); } };
  const inLesson = stage.st !== 'match' && stage.li >= 0 && stage.li < LESSON_COUNT;

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000' }}>
      <div className="match-wrap"><canvas ref={canvasRef} className="game" /></div>
      {!overlay && (
        <div className="row" style={{ position: 'absolute', top: 6, right: 6, zIndex: 5, gap: 4 }}>
          {inLesson && <button className="dark sm" onClick={() => { sfx.click(); dirRef.current?.skipLesson(); }}>Siguiente lección</button>}
          <button className="dark sm" onClick={() => finish(false)}>Saltar tutorial</button>
        </div>
      )}
      {m && overlay === 'pause' && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ minWidth: 280 }}>
            <h2>Pausa</h2>
            <div className="gold">Tutorial · GQJ {m.score[0]} - {m.score[1]} POL</div>
            <button className="green" onClick={resume}>Reanudar</button>
            <div className="row">
              <button className="dark grow sm" onClick={() => onSettings({ ...settings, sound: !settings.sound })}>Sonido: {settings.sound ? 'Sí' : 'No'}</button>
            </div>
            <button className="gold" onClick={() => { m.shutPollo(); resume(); }}>Que Pollo cierre la boca</button>
            <button className="red" onClick={() => finish(false)}>Salir del tutorial</button>
          </div>
        </div>
      )}
      {m && overlay === 'halftime' && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ minWidth: 280 }}>
            <h2>Descanso</h2>
            <div className="big gold">GQJ {m.score[0]} - {m.score[1]} POL</div>
            <div className="small muted">Pollo se toma un agua. Dice que es agua.</div>
            <button className="green" onClick={() => { m.paused = false; setOverlay(null); m.startSecondHalf(); goFullscreen(); }}>2ª Parte</button>
          </div>
        </div>
      )}
      {m && overlay === 'fulltime' && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ minWidth: 300 }}>
            <h2 className="lime">¡Tutorial completado!</h2>
            <div className="big gold">GQJ {m.score[0]} - {m.score[1]} POL</div>
            <div className="small">{m.score[0] > m.score[1] ? 'Has ganado a quince Pollos. Pollo dice que estaba lesionado.' : m.score[0] === m.score[1] ? 'Empate contra quince Pollos. Pollo dice que ha sido justo.' : 'Te han ganado quince Pollos. Pollo dice que es lo normal.'}</div>
            <div className="small muted">Ya sabes jugar. A por la temporada.</div>
            <button className="green" onClick={() => finish(true)}>Terminar</button>
          </div>
        </div>
      )}
    </div>
  );
}
