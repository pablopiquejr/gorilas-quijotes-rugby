import { useMemo, useState } from 'react';
import { dataSyncLabel } from '../../data/DataManager';
import { latestCampaignIndex, loadSeason, tutorialSeen } from '../../save/storage';
import { DIVISIONS, seasonLabel } from '../../season/campaign';
import { sfx } from '../../game/audio';
import { InstallPop } from '../InstallPop';
import { inBrowser, markPop, popPending } from '../install';

const BASE = import.meta.env.BASE_URL;

export function Menu(props: {
  onContinue?: () => void;
  onCampaign: (fresh: boolean) => void;
  onTournament: () => void;
  onQuick: () => void;
  onTutorial: () => void;
  onSettings: () => void;
  error: string | null;
}) {
  const [askNew, setAskNew] = useState(false);
  // aviso de descarga: sale solo al entrar en el navegador; luego queda el botón de debajo del escudo
  const [pop, setPop] = useState(popPending);
  const firstTime = useMemo(() => !tutorialSeen(), []);

  // dónde va la campaña: división y temporada de la última partida
  const where = useMemo(() => {
    const n = latestCampaignIndex();
    const c = n == null ? null : loadSeason('madrid-gorilas', n)?.campaign;
    return c ? `${DIVISIONS[c.division].name} · ${seasonLabel(c.year)}${c.finale?.stage === 'done' ? ' · Campaña completada' : ''}` : '3ª Regional · Grupo A · 2026/2027';
  }, []);

  const campaign = () => {
    sfx.unlock(); sfx.click();
    if (latestCampaignIndex() != null) setAskNew(true);
    else props.onCampaign(false);
  };

  return (
    <div className="screen" style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
      <div className="col center" style={{ flex: '0 0 38%', height: '100%' }}>
        <img src={`${BASE}assets/logos/GQJ.png`} alt="Unión Quijote Gorilas Rugby" style={{ height: '62%', maxHeight: 250, objectFit: 'contain', filter: 'drop-shadow(0 3px 0 rgba(0,0,0,0.25))' }} />
        {inBrowser && <button className="gold sm" onClick={() => { sfx.unlock(); sfx.click(); setPop(true); }}>⬇ Descargar el juego</button>}
      </div>
      <div className="col grow menu-col" style={{ gap: 9, maxWidth: 400 }}>
        <div>
          <h1 className="pink" style={{ fontSize: 24 }}>GORILAS QUIJOTES</h1>
          <h2 style={{ color: 'var(--text)' }}>RUGBY <span className="lime">· RETRO</span></h2>
          <div className="small muted">{where}</div>
        </div>
        {props.onContinue && <button className="green" onClick={() => { sfx.unlock(); sfx.click(); props.onContinue!(); }}>▶ Continuar</button>}
        <button onClick={campaign}>Modo Campaña</button>
        <div className="row" style={{ gap: 9 }}>
          <button className="gold grow" onClick={() => { sfx.unlock(); sfx.click(); props.onQuick(); }}>Partido rápido</button>
          <button className="dark grow" onClick={() => { sfx.unlock(); sfx.click(); props.onTournament(); }}>Torneos</button>
        </div>
        <div className="row" style={{ gap: 9 }}>
          {/* sin carteles de controles en el partido: a quien no lo ha hecho nunca, el tutorial se le ve el primero */}
          <button className={(firstTime ? 'green' : 'dark') + ' grow'} onClick={() => { sfx.unlock(); sfx.click(); props.onTutorial(); }}>{firstTime ? '¿Primera vez? Tutorial' : 'Tutorial'}</button>
          <button className="dark grow" onClick={() => { sfx.unlock(); sfx.click(); props.onSettings(); }}>Ajustes</button>
        </div>
        {props.error && <div className="panel red small">Error: {props.error}</div>}
      </div>
      <div className="sync">{dataSyncLabel()}</div>
      {pop && !askNew && <InstallPop onClose={() => { markPop(); setPop(false); }} />}
      {askNew && (
        <div className="overlay">
          <div className="panel pinkb col" style={{ maxWidth: 360 }}>
            <h2>Campaña existente</h2>
            <div className="small muted">Ya tienes una campaña de Gorilas Quijotes guardada ({where}).</div>
            <div className="row">
              <button className="green grow" onClick={() => { setAskNew(false); props.onCampaign(false); }}>Continuar</button>
              <button className="red grow" onClick={() => { if (confirm('¿Empezar de cero en 3ª Regional? Se perderán las temporadas de la campaña y los Gorilas vuelven a su nivel inicial (la plantilla editada se conserva).')) { setAskNew(false); props.onCampaign(true); } }}>Nueva</button>
            </div>
            <button className="ghost sm" onClick={() => setAskNew(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
