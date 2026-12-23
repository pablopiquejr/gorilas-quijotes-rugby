import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignState, Fixture, Pack, SeasonSave, Settings } from './data/types';
import { DataManager } from './data/DataManager';
import { deleteAllSeasons, latestCampaignIndex, loadActive, loadSeason, loadSettings, newSeason, saveActive, saveSeason, saveSettings, setTutorialSeen, tutorialSeen } from './save/storage';
import { allFixtures, seasonFinished, skipByeRounds, teamById } from './season/season';
import { CAMPAIGN_PACK, ME, composeCampaignPack, computeSeasonResult, goalReached, isCampaignSave, makeSpecialFixture, newCampaign, nextCampaignState, type CampaignBase } from './season/campaign';
import { Cinematic, type CineKind } from './ui/screens/Cinematic';
import { Menu } from './ui/screens/Menu';
import { PackSelect } from './ui/screens/PackSelect';
import { SeasonHub, simulateFixture } from './ui/screens/SeasonHub';
import { PreMatch, type MatchSetup } from './ui/screens/PreMatch';
import { MatchScreen } from './ui/screens/MatchScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { TutorialScreen } from './ui/screens/Tutorial';
import { QuickMatch, type QuickGame } from './ui/screens/QuickMatch';
import { goFullscreen } from './ui/common';
import { sfx } from './game/audio';
import { music } from './game/music';
import { ErrorBoundary } from './ui/ErrorBoundary';

export type Screen = 'MENU' | 'PACK_SELECT' | 'SEASON_HUB' | 'PRE_MATCH' | 'MATCH' | 'SETTINGS' | 'CINEMATIC' | 'TUTORIAL' | 'QUICK';

/** Pantallas de partido: sin música de menú. */
const inGame = (s: Screen) => s === 'MATCH' || s === 'TUTORIAL';

/**
 * Comprueba la campaña tras cada cambio: al acabar la temporada calcula quién sube y quién baja,
 * y lanza el final (copa al cumplir el objetivo; asado tras el partido contra España).
 */
function campaignCheck(base: CampaignBase | null, pack: Pack, s: SeasonSave): CineKind | null {
  if (!s.campaign || !base) return null;
  const c = (s.campaign = { ...s.campaign });
  if (!c.result && seasonFinished(pack, s)) c.result = computeSeasonResult(base, pack, s);
  if (c.result && !c.finale) {
    const g = goalReached(c);
    if (g) { c.finale = { reason: g, stage: 'cup' }; return 'cup'; }
  }
  if (c.finale?.stage === 'special' && c.special && s.fixtures[c.special.id]) { c.finale = { ...c.finale, stage: 'asado' }; return 'asado'; }
  return null;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('MENU');
  const [settings, setSettingsState] = useState<Settings>(loadSettings());
  const [pack, setPack] = useState<Pack | null>(null);
  const [save, setSave] = useState<SeasonSave | null>(null);
  const [fixture, setFixture] = useState<Fixture | null>(null);
  /** La alineación que se elige es para simular el partido, no para jugarlo. */
  const [simming, setSimming] = useState(false);
  const [setup, setSetup] = useState<MatchSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [cine, setCine] = useState<CineKind | null>(null);
  const baseRef = useRef<CampaignBase | null>(null);
  const [tutPack, setTutPack] = useState<Pack | null>(null);
  const [tutBack, setTutBack] = useState<Screen>('MENU');
  // Partido rápido: va aparte de la temporada y no se guarda
  const [quick, setQuick] = useState<QuickGame | null>(null);
  const [quickLast, setQuickLast] = useState<string | null>(null);

  // Nueva versión publicada: recarga la página, así que solo se aplica en el menú (antes también saltaba mientras se
  // elegían los equipos de un partido rápido, y devolvía al menú sin llegar a jugar)
  useEffect(() => {
    const h = () => setUpdateReady(true);
    window.addEventListener('gqj-update', h);
    return () => window.removeEventListener('gqj-update', h);
  }, []);
  useEffect(() => {
    if (updateReady && screen === 'MENU') {
      (window as unknown as { __gqjApplyUpdate?: () => void }).__gqjApplyUpdate?.();
    }
  }, [updateReady, screen]);

  const setSettings = (s: Settings) => { setSettingsState(s); saveSettings(s); sfx.enabled = s.sound; sfx.vibration = s.vibration; };

  useEffect(() => { sfx.enabled = settings.sound; sfx.vibration = settings.vibration; }, []);

  // Música 8 bits solo en los menús (el navegador exige un primer toque para sonar)
  const [audioReady, setAudioReady] = useState(false);
  useEffect(() => {
    // en cada toque, no solo el primero: tras una llamada o al volver a la app, el iPhone deja el audio interrumpido
    const unlock = () => { sfx.unlock(); setAudioReady(true); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  useEffect(() => {
    const want = () => audioReady && settings.music && settings.sound && !inGame(screen) && document.visibilityState === 'visible';
    const sync = () => { if (want()) music.start(); else music.stop(); };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [audioReady, settings.music, settings.sound, screen]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2200); return () => clearTimeout(t); } }, [toast]);

  /** Paquete de una temporada: en la campaña se monta con la división de los Gorilas de ese año. */
  const packFor = useCallback(async (s: SeasonSave): Promise<Pack> => {
    if (isCampaignSave(s)) {
      const base = await DataManager.getCampaignBase();
      baseRef.current = base;
      if (!s.campaign) s.campaign = newCampaign(base, s.seasonIndex > 0);
      const p = composeCampaignPack(base, s);
      setPack(p);
      return p;
    }
    baseRef.current = null;
    const p = await DataManager.getPack(s.packId);
    setPack(p);
    return p;
  }, []);

  /** Abre (o crea) la temporada de un pack para un equipo. `campaign`: estado de la campaña para una temporada nueva. */
  const openSeason = useCallback(async (packId: string, seasonIndex: number, teamId?: string, fresh = false, campaign?: CampaignState) => {
    try {
      setError(null);
      setQuick(null);
      let s = fresh ? null : loadSeason(packId, seasonIndex);
      if (s && !isCampaignSave(s)) {
        // temporada de una versión anterior de los datos (el Seis Naciones de jugadores ficticios): se empieza de nuevo
        const bp = await DataManager.getPack(packId);
        if (bp.teams.some((t) => t.nation)) {
          const ids = new Set(allFixtures(bp, s).map((f) => f.id));
          const team = bp.teams.some((t) => t.teamId === s!.controlledTeamId) ? s.controlledTeamId : undefined;
          if (!team || Object.keys(s.fixtures).some((id) => !ids.has(id))) { teamId = teamId || team; s = null; }
        }
      }
      if (!s) {
        if (packId === CAMPAIGN_PACK && (!teamId || teamId === ME)) {
          s = newSeason(packId, seasonIndex, ME);
          if (campaign) s.campaign = campaign;
        } else {
          const bp = await DataManager.getPack(packId);
          s = newSeason(packId, seasonIndex, teamId || bp.meta.controlledTeamId || bp.teams[0].teamId);
        }
      }
      const p = await packFor(s);
      // simula lo que falte hasta la jornada actual (p. ej. el Grupo B tras actualizar los datos)
      skipByeRounds(p, s, settings);
      const go = campaignCheck(baseRef.current, p, s);
      saveSeason(s);
      saveActive({ packId, seasonIndex });
      setSave(s);
      if (go) { setCine(go); setScreen('CINEMATIC'); } else setScreen('SEASON_HUB');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [packFor, settings]);

  /** Campaña nueva desde cero (se conservan la plantilla editada y las alineaciones). */
  const newCampaignRun = useCallback(() => {
    deleteAllSeasons(CAMPAIGN_PACK);
    openSeason(CAMPAIGN_PACK, 0, ME, true);
  }, [openSeason]);

  const continueActive = useCallback(() => {
    const a = loadActive();
    if (a) openSeason(a.packId, a.seasonIndex);
  }, [openSeason]);

  /** Guarda la temporada; si toca una escena del final de campaña, la devuelve. */
  const updateSave = (s: SeasonSave): CineKind | null => {
    const go = pack ? campaignCheck(baseRef.current, pack, s) : null;
    saveSeason(s);
    setSave({ ...s });
    return go;
  };
  const playCine = (k: CineKind) => { setCine(k); setScreen('CINEMATIC'); };

  /** Tutorial con los Gorilas (los de la campaña en curso si se viene de ella) contra quince Pollos. */
  const openTutorial = async (back: Screen) => {
    goFullscreen();
    try {
      const hasGqj = (p: Pack | null) => !!p && p.roster.filter((x) => x.teamId === ME).length >= 15 && p.teams.some((t) => t.teamId === ME);
      const p = hasGqj(pack) ? pack! : await DataManager.getPack(CAMPAIGN_PACK);
      setTutPack(p);
      setTutBack(back);
      setScreen('TUTORIAL');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const tutorialDone = (completed: boolean) => {
    if (completed || !tutorialSeen()) setTutorialSeen(completed ? 'done' : 'skipped');
    setTutPack(null);
    setScreen(tutBack === 'SEASON_HUB' && pack && save ? 'SEASON_HUB' : 'MENU');
  };
  /** Fin de una escena: la copa desbloquea el partido contra España; el asado cierra la campaña. */
  const cineDone = () => {
    if (save?.campaign && pack) {
      const c = { ...save.campaign };
      const s: SeasonSave = { ...save, campaign: c };
      if (cine === 'cup' && c.finale?.stage === 'cup') { c.finale = { ...c.finale, stage: 'special' }; c.special = makeSpecialFixture(pack, s); }
      else if (cine === 'asado' && c.finale?.stage === 'asado') c.finale = { ...c.finale, stage: 'done' };
      saveSeason(s);
      setSave(s);
    }
    setCine(null);
    setScreen(save ? 'SEASON_HUB' : 'MENU');
  };

  // el partido rápido usa su propio paquete y su temporada en memoria
  const mPack = quick ? quick.pack : pack;
  const mSave = quick ? quick.save : save;
  const mFixture = quick ? quick.fixture : fixture;
  const quickDone = (s: SeasonSave | null) => {
    const q = quick!;
    const r = s?.fixtures[q.fixture.id];
    const h = teamById(q.pack, q.fixture.homeTeamId), a = teamById(q.pack, q.fixture.awayTeamId!);
    setQuickLast(r ? `${h?.shortName || h?.name} ${r.homeScore} - ${r.awayScore} ${a?.shortName || a?.name}` : null);
    setScreen('QUICK');
  };

  return (
    <>
      <ErrorBoundary key={screen} onExit={() => setScreen('MENU')}>
      {screen === 'MENU' && (
        <Menu
          onContinue={loadActive() ? continueActive : undefined}
          onCampaign={(fresh) => {
            if (fresh) newCampaignRun();
            else { const n = latestCampaignIndex(); openSeason(CAMPAIGN_PACK, n ?? 0, ME, n == null); }
          }}
          onTournament={() => setScreen('PACK_SELECT')}
          onQuick={() => setScreen('QUICK')}
          onTutorial={() => openTutorial('MENU')}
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
          onSettings={setSettings}
          onSave={(s) => { const go = updateSave(s); if (go) playCine(go); }}
          onReloadPack={() => packFor(save)}
          onPlay={(f) => { setFixture(f); setSimming(false); setScreen('PRE_MATCH'); }}
          onSimulate={(f) => { setFixture(f); setSimming(true); setScreen('PRE_MATCH'); }}
          onMenu={() => setScreen('MENU')}
          onNewSeason={() => {
            if (save.campaign?.result) openSeason(CAMPAIGN_PACK, save.seasonIndex + 1, ME, true, nextCampaignState(save.campaign));
            else openSeason(pack.meta.id, save.seasonIndex + 1, save.controlledTeamId, true);
          }}
          onNewCampaign={newCampaignRun}
          onCinematic={playCine}
          onTutorial={() => openTutorial('SEASON_HUB')}
          onToast={setToast}
        />
      )}
      {screen === 'QUICK' && (
        <QuickMatch
          settings={settings} last={quickLast}
          onBack={() => { setQuick(null); setScreen('MENU'); }}
          onPlay={(g) => { goFullscreen(); setQuick(g); setScreen('PRE_MATCH'); }}
        />
      )}
      {screen === 'PRE_MATCH' && mPack && mSave && mFixture && (
        <PreMatch
          pack={mPack} save={mSave} fixture={mFixture} settings={settings}
          onBack={() => setScreen(quick ? 'QUICK' : 'SEASON_HUB')}
          onStart={(s) => { setSetup(s); setScreen('MATCH'); }}
          onSim={simming && !quick ? () => {
            const r = simulateFixture(mPack, mSave, mFixture, settings);
            setSimming(false);
            setToast(r.msg);
            const go = updateSave(r.save); if (go) playCine(go); else setScreen('SEASON_HUB');
          } : undefined}
        />
      )}
      {screen === 'MATCH' && mPack && mSave && mFixture && setup && (
        <MatchScreen
          pack={mPack} save={mSave} fixture={mFixture} setup={setup} settings={settings} quick={!!quick}
          onSettings={setSettings}
          onDone={(s) => {
            if (quick) { quickDone(s); return; }
            const go = s ? updateSave(s) : null; if (go) playCine(go); else setScreen('SEASON_HUB');
          }}
        />
      )}
      {screen === 'TUTORIAL' && tutPack && (
        <TutorialScreen pack={tutPack} settings={settings} onSettings={setSettings} onDone={tutorialDone} />
      )}
      {screen === 'CINEMATIC' && cine && pack && save && (
        <Cinematic kind={cine} pack={pack} save={save} onDone={cineDone} />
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
