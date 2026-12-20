import { useCallback, useEffect, useState } from 'react';
import type { Fixture, Pack, SeasonSave, Settings } from './data/types';
import { DataManager } from './data/DataManager';
import { loadActive, loadSeason, loadSettings, newSeason, saveActive, saveSeason, saveSettings } from './save/storage';
import { skipByeRounds } from './season/season';
import { Menu } from './ui/screens/Menu';
import { PackSelect } from './ui/screens/PackSelect';
import { SeasonHub } from './ui/screens/SeasonHub';
import { PreMatch, type MatchSetup } from './ui/screens/PreMatch';
import { MatchScreen } from './ui/screens/MatchScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { sfx } from './game/audio';
import { music } from './game/music';
import { ErrorBoundary } from './ui/ErrorBoundary';

export type Screen = 'MENU' | 'PACK_SELECT' | 'SEASON_HUB' | 'PRE_MATCH' | 'MATCH' | 'SETTINGS';

export default function App() {
  const [screen, setScreen] = useState<Screen>('MENU');
  const [settings, setSettingsState] = useState<Settings>(loadSettings());
  const [pack, setPack] = useState<Pack | null>(null);
  const [save, setSave] = useState<SeasonSave | null>(null);
  const [fixture, setFixture] = useState<Fixture | null>(null);
  const [setup, setSetup] = useState<MatchSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  // Nueva versión publicada: se aplica fuera de los partidos para no cortar el juego
  useEffect(() => {
    const h = () => setUpdateReady(true);
    window.addEventListener('gqj-update', h);
    return () => window.removeEventListener('gqj-update', h);
  }, []);
  useEffect(() => {
    if (updateReady && screen !== 'MATCH') {
      (window as unknown as { __gqjApplyUpdate?: () => void }).__gqjApplyUpdate?.();
    }
  }, [updateReady, screen]);

  const setSettings = (s: Settings) => { setSettingsState(s); saveSettings(s); sfx.enabled = s.sound; sfx.vibration = s.vibration; };

  useEffect(() => { sfx.enabled = settings.sound; sfx.vibration = settings.vibration; }, []);

  // Música 8 bits solo en los menús (el navegador exige un primer toque para sonar)
  const [audioReady, setAudioReady] = useState(false);
  useEffect(() => {
    const unlock = () => { sfx.unlock(); setAudioReady(true); };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  useEffect(() => {
    const want = () => audioReady && settings.music && settings.sound && screen !== 'MATCH' && document.visibilityState === 'visible';
    const sync = () => { if (want()) music.start(); else music.stop(); };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [audioReady, settings.music, settings.sound, screen]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2200); return () => clearTimeout(t); } }, [toast]);

  const reloadPack = useCallback(async (packId: string) => {
    const p = await DataManager.getPack(packId);
    setPack(p);
    return p;
  }, []);

  /** Abre (o crea) la temporada de un pack para un equipo. */
  const openSeason = useCallback(async (packId: string, seasonIndex: number, teamId?: string, fresh = false) => {
    try {
      setError(null);
      const p = await reloadPack(packId);
      let s = fresh ? null : loadSeason(packId, seasonIndex);
      if (!s) {
        const tid = teamId || p.meta.controlledTeamId || p.teams[0].teamId;
        s = newSeason(packId, seasonIndex, tid);
        skipByeRounds(p, s, settings);
        saveSeason(s);
      } else {
        // simula lo que falte hasta la jornada actual (p. ej. el Grupo B tras actualizar los datos)
        skipByeRounds(p, s, settings);
        saveSeason(s);
      }
      saveActive({ packId, seasonIndex });
      setSave(s);
      setScreen('SEASON_HUB');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [reloadPack, settings]);

  const continueActive = useCallback(() => {
    const a = loadActive();
    if (a) openSeason(a.packId, a.seasonIndex);
  }, [openSeason]);

  const updateSave = (s: SeasonSave) => { saveSeason(s); setSave({ ...s }); };

  return (
    <>
      <ErrorBoundary key={screen} onExit={() => setScreen('MENU')}>
      {screen === 'MENU' && (
        <Menu
          onContinue={loadActive() ? continueActive : undefined}
          onCampaign={(fresh) => openSeason('madrid-gorilas', 0, 'GQJ', fresh)}
          onTournament={() => setScreen('PACK_SELECT')}
          onSettings={() => setScreen('SETTINGS')}
          error={error}
        />
      )}
      {screen === 'PACK_SELECT' && (
        <PackSelect onBack={() => setScreen('MENU')} onOpen={(packId, idx, team, fresh) => openSeason(packId, idx, team, fresh)} />
      )}
      {screen === 'SETTINGS' && (
        <SettingsScreen settings={settings} onChange={setSettings} onBack={() => setScreen('MENU')} onToast={setToast} />
      )}
      {screen === 'SEASON_HUB' && pack && save && (
        <SeasonHub
          pack={pack}
          save={save}
          settings={settings}
          onSave={updateSave}
          onReloadPack={() => reloadPack(pack.meta.id)}
          onPlay={(f) => { setFixture(f); setScreen('PRE_MATCH'); }}
          onMenu={() => setScreen('MENU')}
          onNewSeason={() => openSeason(pack.meta.id, save.seasonIndex + 1, save.controlledTeamId, true)}
          onToast={setToast}
        />
      )}
      {screen === 'PRE_MATCH' && pack && save && fixture && (
        <PreMatch
          pack={pack} save={save} fixture={fixture} settings={settings}
          onBack={() => setScreen('SEASON_HUB')}
          onStart={(s) => { setSetup(s); setScreen('MATCH'); }}
        />
      )}
      {screen === 'MATCH' && pack && save && fixture && setup && (
        <MatchScreen
          pack={pack} save={save} fixture={fixture} setup={setup} settings={settings}
          onSettings={setSettings}
          onDone={(s) => { if (s) updateSave(s); setScreen('SEASON_HUB'); }}
        />
      )}
      </ErrorBoundary>
      {toast && <div className="toast">{toast}</div>}
      <div className="rotate">
        <div className="phone" />
        <h2 className="pink">GIRA TU DISPOSITIVO</h2>
        <div className="muted">Gorilas Quijotes Rugby se juega en horizontal</div>
      </div>
    </>
  );
}
