import { useMemo, useState } from 'react';
import type { Fixture, KitChoice, KoStage, Lineup, Pack, Player, SeasonSave, Settings } from '../../data/types';
import { kitOf } from '../../data/types';
import { kitsClash, spareKit } from '../../data/kits';
import { POSITIONS, POS_SHORT, autoLineup, displayName, playerAverage, positionFit, positionSuitability, bestKicker } from '../../data/positions';
import { loadLineup, saveLineup } from '../../save/storage';
import { KO_LABEL, isKo, teamById, teamLevel, seedFor } from '../../season/season';
import { Crest, KitSwatch, Portrait, colorDistance, goFullscreen } from '../common';
import { sfx } from '../../game/audio';
import { WEATHER_FX, weatherFor, type WeatherKind } from '../../game/weather';
import { rivalReport, rivalVerdict } from '../../game/coach';
import { INJURY_GAMES, IRON_STAMINA, MAX_STREAK, autoLineupFit, available, fitInfo, withFatigue } from '../../season/fatigue';

/** Equipación del rival: sus dos kits o una de cambio lisa (para que no se confunda con la nuestra). */
export type OppKitChoice = KitChoice | 'spare';

export interface MatchSetup {
  userXV: Player[]; userBench: Player[]; oppXV: Player[]; oppBench: Player[];
  userKit: KitChoice; oppKit: OppKitChoice; kickerId: string | null; receiver: 0 | 1; seed: number; oppLevel: number; gap: number;
  weather: WeatherKind;
}

/** Alineación guardada, quitando a los lesionados (su hueco queda vacío para elegir sustituto). */
function validLineup(l: Lineup | null, players: Player[], save: SeasonSave): Lineup | null {
  if (!l) return null;
  const ids = new Set(players.map((p) => p.id));
  if (l.starters.length !== 15 || l.starters.some((id) => !id || !ids.has(id))) return null;
  const ok = (id: string | null) => !!id && available(players.find((p) => p.id === id)!, save);
  const starters = l.starters.map((id) => (ok(id) ? id : null));
  return { starters, bench: l.bench.filter((id) => ids.has(id) && !starters.includes(id) && ok(id)), kicker: l.kicker && starters.includes(l.kicker) ? l.kicker : null };
}

function FitBadge({ p, save }: { p: Player; save: SeasonSave }) {
  const f = fitInfo(p, save);
  return <span className={'small ' + f.cls} title={f.label} style={{ width: 44, textAlign: 'right' }}>{f.short}</span>;
}

export function PreMatch({ pack, save, fixture, settings, onBack, onStart, onSim }: {
  pack: Pack; save: SeasonSave; fixture: Fixture; settings: Settings; onBack: () => void; onStart: (s: MatchSetup) => void;
  /** Viene de «Simular»: se elige la alineación y se simula con ella en lugar de jugar. */
  onSim?: () => void;
}) {
  const meId = save.controlledTeamId;
  const home = fixture.homeTeamId === meId;
  const me = teamById(pack, meId)!;
  const opp = teamById(pack, home ? fixture.awayTeamId : fixture.homeTeamId)!;
  const players = useMemo(() => pack.roster.filter((p) => p.teamId === meId), [pack, meId]);
  const oppPlayers = useMemo(() => pack.roster.filter((p) => p.teamId === opp.teamId), [pack, opp]);
  const [lineup, setLineup] = useState<Lineup>(() => validLineup(loadLineup(pack.meta.id, meId), players, save) || autoLineupFit(players, save));
  const [slot, setSlot] = useState<number | null>(null); // 0..14 titulares, 15..22 banquillo
  const [kit, setKit] = useState<KitChoice>(home ? 'home' : 'away');
  const [step, setStep] = useState<'lineup' | 'toss'>('lineup');
  const [toss, setToss] = useState<{ call?: 'cara' | 'cruz'; result?: 'cara' | 'cruz'; won?: boolean; flipping?: boolean }>({});
  const byId = (id: string | null) => players.find((p) => p.id === id) || null;
  const weather = useMemo(() => weatherFor(fixture.date, seedFor(save.createdAt, fixture.id, 'tiempo')), [fixture, save.createdAt]);

  // Equipación del rival: la elige el usuario; si no la toca, su primera salvo choque con la nuestra (entonces la
  // segunda y, si aún se confunden, la de cambio lisa)
  const [oppPick, setOppPick] = useState<OppKitChoice | null>(null);
  const autoOpp: OppKitChoice = useMemo(() => {
    const mine = kitOf(me, kit);
    const first: KitChoice = colorDistance(mine.shirt, kitOf(opp, 'home').shirt) < 110 ? 'away' : 'home';
    return kitsClash(mine, kitOf(opp, first)) ? 'spare' : first;
  }, [kit, me, opp]);
  const oppKitChoice = oppPick ?? autoOpp;
  const oppKitOf = (c: OppKitChoice) => (c === 'spare' ? spareKit(kitOf(me, kit), kitOf(opp, 'home'), kitOf(opp, 'away')) : kitOf(opp, c));
  const oppKit = oppKitOf(oppKitChoice);
  const kitClash = kitsClash(kitOf(me, kit), oppKit);
  const [kitWarn, setKitWarn] = useState(false);

  const assign = (p: Player) => {
    if (slot === null) return;
    if (!available(p, save)) { sfx.click(); return; }
    const l: Lineup = { starters: [...lineup.starters], bench: [...lineup.bench], kicker: lineup.kicker };
    const cur = slot < 15 ? l.starters[slot] : l.bench[slot - 15] ?? null;
    const si = l.starters.indexOf(p.id), bi = l.bench.indexOf(p.id);
    if (si >= 0) l.starters[si] = cur;
    else if (bi >= 0) { if (cur) l.bench[bi] = cur; else l.bench.splice(bi, 1); }
    if (slot < 15) l.starters[slot] = p.id; else { if (slot - 15 < l.bench.length) l.bench[slot - 15] = p.id; else l.bench.push(p.id); }
    l.bench = l.bench.filter((x) => x && !l.starters.includes(x)) as string[];
    if (l.kicker && !l.starters.includes(l.kicker)) l.kicker = bestKicker(l.starters.map(byId).filter(Boolean) as Player[]);
    setLineup(l);
    setSlot(null);
    sfx.click();
  };

  const candidates = useMemo(() => {
    if (slot === null) return [];
    // banquillo: se ordena según el puesto del titular al que más se parece el jugador actual del hueco
    const cur = slot < 15 ? null : players.find((p) => p.id === lineup.bench[slot - 15]);
    const pi = slot < 15 ? slot : cur ? Math.max(0, POSITIONS.indexOf(cur.preferredPositions[0] || '')) : -1;
    return [...players].sort((a, b) => Number(available(b, save)) - Number(available(a, save)) || (pi >= 0 ? positionSuitability(b, pi) - positionSuitability(a, pi) : 0) || playerAverage(b) - playerAverage(a));
  }, [slot, players, lineup, save]);

  const startersOk = lineup.starters.every((id) => !!id);

  const oppLineup = useMemo(() => autoLineup(oppPlayers), [oppPlayers]);
  const oppXV = useMemo(() => oppLineup.starters.map((id) => oppPlayers.find((p) => p.id === id)!).filter(Boolean), [oppLineup, oppPlayers]);
  const oppLvl = teamLevel(pack, opp.teamId, settings);
  const report = useMemo(() => rivalReport(oppXV, lineup.starters.map(byId).filter(Boolean) as Player[]), [oppXV, lineup]);

  const begin = (receiver: 0 | 1) => {
    saveLineup(pack.meta.id, meId, lineup);
    const ol = oppLineup;
    const oxv = oppXV;
    goFullscreen();
    onStart({
      userXV: lineup.starters.map((id) => withFatigue(byId(id)!, save)),
      userBench: lineup.bench.map(byId).filter(Boolean) as Player[],
      oppXV: oxv.length === 15 ? oxv : oppPlayers.slice(0, 15),
      oppBench: ol.bench.map((id) => oppPlayers.find((p) => p.id === id)!).filter(Boolean).slice(0, 8),
      userKit: kit, oppKit: oppKitChoice, kickerId: lineup.kicker, receiver,
      seed: seedFor(save.createdAt, fixture.id, Date.now()),
      // modo pacífico de la campaña: rivales flojísimos (casi imposible perder)
      oppLevel: save.campaign?.peaceful ? 0 : oppLvl, gap: opp.gap ?? 0,
      weather,
    });
  };

  const flip = (call: 'cara' | 'cruz') => {
    sfx.unlock(); sfx.click();
    setToss({ call, flipping: true });
    setTimeout(() => {
      const result: 'cara' | 'cruz' = Math.random() < 0.5 ? 'cara' : 'cruz';
      const won = result === call;
      setToss({ call, result, won, flipping: false });
      if (!won) setTimeout(() => begin(Math.random() < 0.5 ? 0 : 1), 1400);
    }, 900);
  };

  const selPlayer = slot !== null ? (slot < 15 ? byId(lineup.starters[slot]) : byId(lineup.bench[slot - 15] ?? null)) : null;

  return (
    <div className="screen">
      <div className="row between">
        <div className="row"><Crest team={me} /><b className="pink">{me.teamId}</b><span className="muted">vs</span><b>{opp.teamId}</b><Crest team={opp} />
          <span className="small muted">{fixture.special ? 'Partido especial' : pack.meta.id === 'quick' ? 'Partido rápido' : isKo(fixture) ? KO_LABEL[fixture.stage as KoStage] : `${fixture.stage === 'POOL' ? `Grupo ${fixture.group} · ` : ''}J${fixture.round}`} · {fixture.venue}</span></div>
        <div className="row"><button className="dark sm" onClick={onBack}>Volver</button></div>
      </div>
      {step === 'lineup' && (
        <div className="row grow" style={{ alignItems: 'stretch', minHeight: 0 }}>
          <div className="panel col scroll" style={{ flex: '0 0 44%' }}>
            <div className="row between"><h3>Alineación</h3><button className="dark sm" onClick={() => setLineup(autoLineupFit(players, save))}>Auto</button></div>
            {POSITIONS.map((pos, i) => {
              const p = byId(lineup.starters[i]);
              const fit = p ? positionFit(p, i) : 0;
              return (
                <div key={i} className={'list-item' + (slot === i ? ' sel' : '')} onClick={() => setSlot(i)}>
                  <span className="gold" style={{ width: 26 }}>{i + 1}</span>
                  <span className="small muted" style={{ width: 22 }}>{POS_SHORT[i]}</span>
                  <span className="grow">{p ? displayName(p) : <i className="red">—vacío—</i>}</span>
                  {p && <span className={'small ' + (fit === 3 ? 'lime' : fit === 2 ? 'gold' : 'red')}>{fit === 3 ? '★' : fit === 2 ? '◆' : '!'}</span>}
                  {p && lineup.kicker === p.id && <span className="small pink">PAT</span>}
                  {p && <FitBadge p={p} save={save} />}
                </div>
              );
            })}
            <h3>Banquillo</h3>
            {Array.from({ length: 8 }, (_, j) => {
              const p = byId(lineup.bench[j] ?? null);
              return (
                <div key={j} className={'list-item' + (slot === 15 + j ? ' sel' : '')} onClick={() => setSlot(15 + j)}>
                  <span className="gold" style={{ width: 26 }}>{16 + j}</span><span className="grow">{p ? displayName(p) : <span className="muted">—</span>}</span>
                  {p && <FitBadge p={p} save={save} />}
                </div>
              );
            })}
          </div>
          <div className="panel col grow" style={{ minHeight: 0 }}>
            {slot === null ? (
              <>
                <div className="scroll col">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <div className="col grow">
                    <h3>Equipaciones</h3>
                    <div className="row" style={{ alignItems: 'flex-end', gap: 14 }}>
                      <div className="col center">
                        <Portrait ap={(byId(lineup.starters[9]) || players[0]).appearance} kit={kitOf(me, kit)} scale={3} />
                        <b className="small pink">{me.teamId}</b>
                      </div>
                      <span className="muted">vs</span>
                      <div className="col center">
                        <Portrait ap={(oppXV[9] ?? oppPlayers[0]).appearance} kit={oppKit} scale={3} />
                        <b className="small">{opp.teamId}</b>
                      </div>
                    </div>
                    <div className="row small"><span style={{ width: 40 }}>{me.teamId}</span>
                      <button className={'sm dark ' + (kit === 'home' ? 'active' : '')} onClick={() => { sfx.click(); setKit('home'); }}><KitSwatch kit={kitOf(me, 'home')} /> Kit 1</button>
                      <button className={'sm dark ' + (kit === 'away' ? 'active' : '')} onClick={() => { sfx.click(); setKit('away'); }}><KitSwatch kit={kitOf(me, 'away')} /> Kit 2</button>
                    </div>
                    <div className="row small"><span style={{ width: 40 }}>{opp.teamId}</span>
                      {(['home', 'away', 'spare'] as const).map((c) => (
                        <button key={c} className={'sm dark ' + (oppKitChoice === c ? 'active' : '')} onClick={() => { sfx.click(); setOppPick(c); }}>
                          <KitSwatch kit={oppKitOf(c)} /> {c === 'home' ? 'Kit 1' : c === 'away' ? 'Kit 2' : 'Cambio'}
                        </button>
                      ))}
                    </div>
                    {kitClash
                      ? <div className="small red">⚠ Las dos equipaciones se parecen: en el campo os podéis confundir al pasar.</div>
                      : <div className="small lime">Se distinguen bien.</div>}
                    <h3>Pateador</h3>
                    <select value={lineup.kicker || ''} onChange={(e) => setLineup({ ...lineup, kicker: e.target.value })}>
                      {(lineup.starters.map(byId).filter(Boolean) as Player[]).sort((a, b) => b.attributes.kicking - a.attributes.kicking).map((p) => (
                        <option key={p.id} value={p.id}>{displayName(p)} (Pat {p.attributes.kicking})</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="small muted">Toca un puesto para cambiar al jugador. ★ posición favorita · ◆ jugable · ! fuera de posición.</div>
                <div className="fatigue-box">
                  <h3>Fatiga</h3>
                  <div className="small muted">
                    Cada partido seguido de titular cansa. Al {MAX_STREAK}º seguido el jugador se lesiona ({INJURY_GAMES} partidos de baja); con Resistencia ≥ {IRON_STAMINA} no se lesiona, pero acaba agotado y rinde mucho peor. Descansar un partido lo recupera.
                  </div>
                  <div className="small"><span className="lime">FRESCO</span> · <span className="lime">●○○</span> 1 seguido · <span className="gold">CANS</span> −10 % · <span className="red">AGOT</span> −35 % · <span className="red">LES</span> de baja</div>
                  {(lineup.starters.map(byId).filter(Boolean) as Player[]).map((p) => ({ p, f: fitInfo(p, save) })).filter((x) => x.f.risk).map(({ p, f }) => (
                    <div key={p.id} className={'small ' + f.cls}>⚠ {displayName(p)}: {f.risk}</div>
                  ))}
                  {lineup.starters.some((id) => !id) && <div className="small red">Hay huecos (lesionados): elige sustitutos.</div>}
                </div>
                <div className="small">Previsión: <b className="gold">{WEATHER_FX[weather].name}</b> · <span className="muted">{WEATHER_FX[weather].note}</span></div>
                <div className="fatigue-box">
                  <h3>Informe de Emma · {opp.shortName || opp.name}</h3>
                  <div className="small"><b>{rivalVerdict(oppLvl, opp.gap)}</b> · <span className="muted">dificultad {settings.difficulty}</span></div>
                  {report.map((t, i) => <div key={i} className="small">• {t}</div>)}
                </div>
                </div>
                {onSim
                  ? <button className="green" disabled={!startersOk} onClick={() => { sfx.click(); saveLineup(pack.meta.id, meId, lineup); onSim(); }}>Simular con esta alineación</button>
                  : kitWarn
                    ? (
                      <div className="fatigue-box col" style={{ gap: 6 }}>
                        <div className="small red">⚠ {me.teamId} y {opp.teamId} van con equipaciones parecidas: os vais a confundir al pasar. ¿Cambiáis alguna?</div>
                        <div className="row">
                          <button className="green sm" onClick={() => { sfx.click(); setOppPick('spare'); setKitWarn(false); }}>Rival con la de cambio</button>
                          <button className="dark sm" onClick={() => { sfx.click(); setKitWarn(false); }}>Elegir yo</button>
                          <button className="dark sm" onClick={() => { sfx.click(); setKitWarn(false); setStep('toss'); }}>Jugar igual</button>
                        </div>
                      </div>
                    )
                    : <button className="green" disabled={!startersOk} onClick={() => { sfx.click(); if (kitClash) setKitWarn(true); else setStep('toss'); }}>Sorteo y al campo</button>}
              </>
            ) : (
              <>
                <div className="row between"><h3>{slot < 15 ? `${slot + 1} · ${POSITIONS[slot]}` : `Banquillo ${slot + 1}`}</h3><button className="dark sm" onClick={() => setSlot(null)}>Cerrar</button></div>
                {selPlayer && <div className="small muted">Actual: {displayName(selPlayer)} · <span className={fitInfo(selPlayer, save).cls}>{fitInfo(selPlayer, save).label}</span></div>}
                <div className="scroll">
                  {candidates.map((p) => {
                    const fit = slot < 15 ? positionFit(p, slot) : -1;
                    const inXV = lineup.starters.indexOf(p.id);
                    const fi = fitInfo(p, save);
                    return (
                      <div key={p.id} className="list-item" style={fi.state === 'injured' ? { opacity: 0.45 } : undefined} onClick={() => assign(p)} title={fi.label + (fi.risk ? ' · ' + fi.risk : '')}>
                        <span className="gold" style={{ width: 22 }}>{p.dorsal}</span>
                        <span className="grow">{displayName(p)} <span className="small muted">{p.position}</span></span>
                        {fit >= 0 && <span className={'small ' + (fit === 3 ? 'lime' : fit === 2 ? 'gold' : 'red')}>{fit === 3 ? '★' : fit === 2 ? '◆' : '!'}</span>}
                        <span className="small">{playerAverage(p).toFixed(1)}</span>
                        <FitBadge p={p} save={save} />
                        <span className="small muted" style={{ width: 34 }}>{inXV >= 0 ? `#${inXV + 1}` : lineup.bench.includes(p.id) ? 'BANQ' : ''}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {step === 'toss' && (
        <div className="panel pinkb col grow center" style={{ gap: 10 }}>
          <h2>Lanzamiento de moneda</h2>
          <div className="huge gold" style={{ transform: toss.flipping ? 'scaleX(0.2)' : 'none', transition: 'transform 0.15s' }}>
            {toss.flipping ? '◎' : toss.result ? toss.result.toUpperCase() : '?'}
          </div>
          {!toss.call && (
            <div className="row"><button onClick={() => flip('cara')}>Cara</button><button className="dark" onClick={() => flip('cruz')}>Cruz</button></div>
          )}
          {toss.result && toss.won && (
            <>
              <div className="lime">¡Has ganado el sorteo!</div>
              <div className="row"><button className="green" onClick={() => begin(0)}>Recibir</button><button className="dark" onClick={() => begin(1)}>Sacar</button></div>
            </>
          )}
          {toss.result && !toss.won && <div className="red">Sorteo para {opp.shortName || opp.name}… ¡al campo!</div>}
        </div>
      )}
    </div>
  );
}
