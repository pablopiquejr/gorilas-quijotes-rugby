import { useEffect, useRef } from 'react';
import type { Pack, Player, SeasonSave } from '../../data/types';
import { kitOf } from '../../data/types';
import { Cine, type CineData, type CineKind } from '../../game/cinematic';
import { VIEW_H, VIEW_W, resetViewWidth } from '../../game/constants';
import { autoLineup } from '../../data/positions';
import { loadLineup } from '../../save/storage';
import { DIVISIONS, ME, finaleTitle, outcomeText, seasonLabel } from '../../season/campaign';
import { formatDate, teamById } from '../../season/season';
import { sfx } from '../../game/audio';

export type { CineKind };

const BASE = import.meta.env.BASE_URL;

function logo(file: string | null | undefined): HTMLImageElement {
  const img = new Image();
  if (file) img.src = `${BASE}assets/logos/${file}`;
  return img;
}

/** Datos de la escena a partir de la partida: XV de los Gorilas, Pollo, la Selección y el resumen de la campaña. */
function buildData(kind: CineKind, pack: Pack, save: SeasonSave): CineData {
  const c = save.campaign!;
  const me = teamById(pack, ME)!;
  const esp = teamById(pack, 'ESP');
  const players = pack.roster.filter((p) => p.teamId === ME);
  const ids = new Set(players.map((p) => p.id));
  const saved = loadLineup(pack.meta.id, ME);
  const starters = saved && saved.starters.every((id) => !!id && ids.has(id)) ? saved.starters : autoLineup(players).starters;
  const squad = starters.map((id) => players.find((p) => p.id === id)).filter(Boolean) as Player[];
  const pollo = players.find((p) => p.traits?.includes('complainer')) ?? null;
  const t = finaleTitle(c);
  const sp = c.special;
  const res = sp ? save.fixtures[sp.id] : undefined;
  const r = c.result;
  const seasons = [...c.past, ...(r ? [{ season: seasonLabel(c.year), division: c.division, pos: r.pos, table: r.table, points: r.points, outcome: r.outcome }] : [])];
  return {
    kind, squad, pollo,
    spain: pack.roster.filter((p) => p.teamId === 'ESP'),
    gqjKit: kitOf(me, 'home'),
    espKit: esp ? kitOf(esp, 'home') : { shirt: '#C8102E', detail: '#F1BF00', shorts: '#1B2A5E', socks: '#C8102E' },
    title: t.title, sub: t.sub,
    reason: c.finale?.reason ?? (r?.outcome === 'champion' ? 'champion' : 'ascent'),
    cup: r?.outcome === 'champion' || r?.pos === 1,
    won: res ? res.homeScore > res.awayScore : null,
    score: res ? `${res.homeScore} - ${res.awayScore}` : '-',
    summary: seasons.map((p) => `${p.season} · ${DIVISIONS[p.division].name} · ${p.pos}º${p.table === DIVISIONS[p.division].name ? '' : ' ' + p.table} · ${outcomeText[p.outcome]}`.toUpperCase()),
    logos: { me: logo(me.logo), esp: logo(esp?.logo) },
    special: { date: formatDate(sp?.date ?? `${c.year + 1}-06-12`), venue: me.stadium },
  };
}

/** Escenas del final de la campaña (copa / asado). Se tocan para avanzar; «Saltar» las termina. */
export function Cinematic({ kind, pack, save, onDone }: { kind: CineKind; pack: Pack; save: SeasonSave; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(false);
  const finish = () => { if (doneRef.current) return; doneRef.current = true; sfx.click(); onDone(); };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    let raf = 0;
    let stopped = false;
    let cleanup = () => {};
    (async () => {
      try { await Promise.all([document.fonts.load('8px Silkscreen'), document.fonts.load('16px Silkscreen')]); } catch { /* sigue */ }
      if (stopped || !ref.current) return;
      const canvas = ref.current;
      resetViewWidth(); // las escenas se dibujan a 480 de ancho
      const ctx = canvas.getContext('2d', { alpha: false })!;
      const scene = new Cine(buildData(kind, pack, save));
      (window as unknown as { __cine?: Cine }).__cine = scene;
      let k = 1;
      const resize = () => {
        const r = canvas.getBoundingClientRect();
        const css = Math.min((r.width || innerWidth) / VIEW_W, (r.height || innerHeight) / VIEW_H);
        k = Math.max(1, Math.min(5, Math.round(css * (devicePixelRatio || 1))));
        if (canvas.width !== VIEW_W * k) { canvas.width = VIEW_W * k; canvas.height = VIEW_H * k; }
      };
      resize();
      const tap = (e: PointerEvent) => { e.preventDefault(); sfx.unlock(); scene.tap(); };
      const key = (e: KeyboardEvent) => {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight') { e.preventDefault(); scene.tap(); }
        if (e.code === 'Escape') finishRef.current();
      };
      addEventListener('resize', resize);
      canvas.addEventListener('pointerdown', tap);
      addEventListener('keydown', key);
      cleanup = () => { removeEventListener('resize', resize); canvas.removeEventListener('pointerdown', tap); removeEventListener('keydown', key); };
      let last = performance.now();
      const loop = (now: number) => {
        if (stopped) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        scene.update(dt);
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.imageSmoothingEnabled = false;
        scene.render(ctx);
        if (scene.done) { finishRef.current(); return; }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); cleanup(); };
  }, []);

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000' }}>
      <div className="match-wrap"><canvas ref={ref} className="game" /></div>
      <button className="dark sm" style={{ position: 'absolute', top: 8, right: 8, zIndex: 5 }} onClick={finish}>Saltar</button>
    </div>
  );
}
