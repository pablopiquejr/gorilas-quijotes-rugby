import type { Settings } from '../../data/types';
import { downloadJson, exportAll, importAll, listSeasons, pickFile } from '../../save/storage';
import { dataSyncLabel } from '../../data/DataManager';

export function SettingsScreen({ settings, onChange, onBack, onToast }: { settings: Settings; onChange: (s: Settings) => void; onBack: () => void; onToast: (s: string) => void }) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  const seasons = listSeasons();
  const Opt = <K extends keyof Settings>({ k, v, label }: { k: K; v: Settings[K]; label: string }) => (
    <button className={'sm ' + (settings[k] === v ? '' : 'dark')} onClick={() => set(k, v)}>{label}</button>
  );

  const copyCode = async () => {
    try { await navigator.clipboard.writeText(btoa(unescape(encodeURIComponent(exportAll())))); onToast('Código copiado al portapapeles'); }
    catch { onToast('No se pudo copiar'); }
  };
  const pasteCode = async () => {
    const code = prompt('Pega aquí tu código de partida');
    if (!code) return;
    try { const n = importAll(decodeURIComponent(escape(atob(code.trim())))); onToast(`${n} datos restaurados`); setTimeout(() => location.reload(), 800); }
    catch (e) { onToast('Código no válido: ' + (e as Error).message); }
  };

  return (
    <div className="screen">
      <div className="row between"><h2 className="pink">Ajustes</h2><button className="dark sm" onClick={onBack}>Volver</button></div>
      <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
        <div className="panel col scroll grow">
          <h3>Dificultad</h3>
          <div className="row"><Opt k="difficulty" v="facil" label="Fácil" /><Opt k="difficulty" v="normal" label="Normal" /><Opt k="difficulty" v="dificil" label="Difícil" /></div>
          <h3>Duración del partido</h3>
          <div className="row"><Opt k="matchLength" v="corta" label="Corta (2' x parte)" /><Opt k="matchLength" v="normal" label="Normal (4')" /><Opt k="matchLength" v="larga" label="Larga (7')" /></div>
          <h3>Ataque rival</h3>
          <div className="row"><Opt k="defenseFast" v={false} label="Velocidad normal (x1)" /><Opt k="defenseFast" v={true} label="Rápido (x3)" /></div>
          <h3>Pase adelantado</h3>
          <div className="row"><Opt k="forwardPassRule" v="block" label="Bloquear pase" /><Opt k="forwardPassRule" v="scrum" label="Pitar melé" /></div>
          <h3>Sonido y vibración</h3>
          <div className="row"><Opt k="sound" v={true} label="Sonido sí" /><Opt k="sound" v={false} label="No" /><Opt k="vibration" v={true} label="Vibración sí" /><Opt k="vibration" v={false} label="No" /></div>
          <div className="row"><Opt k="music" v={true} label="Música menús sí" /><Opt k="music" v={false} label="No" /></div>
          <h3>Ayudas</h3>
          <div className="row"><Opt k="showHints" v={false} label="Ocultar controles" /><Opt k="showHints" v={true} label="Mostrar controles" /></div>
        </div>
        <div className="panel col scroll" style={{ flex: '0 0 44%' }}>
          <h3>Partidas guardadas</h3>
          {seasons.length === 0 && <div className="small muted">No hay temporadas guardadas.</div>}
          {seasons.map((s) => (
            <div key={s.packId + s.seasonIndex} className="small">{s.packId} · T{s.seasonIndex + 1} · {s.controlledTeamId} · {Object.keys(s.fixtures).length} partidos · {new Date(s.updatedAt).toLocaleDateString('es-ES')}</div>
          ))}
          <div className="small muted">Las partidas se guardan automáticamente en este dispositivo. Para pasarlas a otro móvil usa una copia:</div>
          <div className="row wrap">
            <button className="green sm" onClick={() => downloadJson(`gqj-rugby-backup-${new Date().toISOString().slice(0, 10)}.json`, exportAll())}>Exportar copia</button>
            <button className="dark sm" onClick={async () => { try { const n = importAll(await pickFile()); onToast(`${n} datos restaurados`); setTimeout(() => location.reload(), 800); } catch (e) { onToast('Error: ' + (e as Error).message); } }}>Importar copia</button>
          </div>
          <div className="row wrap">
            <button className="dark sm" onClick={copyCode}>Copiar código</button>
            <button className="dark sm" onClick={pasteCode}>Pegar código</button>
          </div>
          <button className="red sm" onClick={() => { if (confirm('¿Borrar TODOS los datos del juego en este dispositivo?')) { Object.keys(localStorage).filter((k) => k.startsWith('gqj_')).forEach((k) => localStorage.removeItem(k)); location.reload(); } }}>Borrar todo</button>
          <div className="small muted" style={{ marginTop: 'auto' }}>{dataSyncLabel()}</div>
        </div>
      </div>
    </div>
  );
}
