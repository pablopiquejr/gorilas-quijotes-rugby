import { useEffect, useRef } from 'react';
import type { Appearance, Kit, Team } from '../data/types';
import { renderPortrait } from '../game/render/sprites';

const BASE = import.meta.env.BASE_URL;

/** Escudo del equipo. `small` es para dentro de las tablas (clasificación y calendario). */
export function Crest({ team, big = false, small = false }: { team?: Team | null; big?: boolean; small?: boolean }) {
  const size = big ? ' big' : small ? ' sm' : '';
  if (!team) return <span className={'crest-ph' + size}>—</span>;
  if (team.logo) return <img className={'crest' + size} src={`${BASE}assets/logos/${team.logo}`} alt={team.teamId} />;
  const s = big ? 64 : small ? 18 : 34;
  return (
    <span className={'crest-ph' + size} style={{ width: s, height: s, background: team.colors.primary, color: team.colors.secondary, borderColor: '#000', boxShadow: `inset 0 -${small ? 3 : 6}px 0 ${team.colors.secondary}` }}>
      {small ? '' : team.teamId}
    </span>
  );
}

export function Portrait({ ap, kit, scale = 3 }: { ap: Appearance; kit: Kit; scale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) renderPortrait(ref.current, ap, kit, scale); }, [ap, kit, scale]);
  return <canvas ref={ref} className="pixel" />;
}

export function KitSwatch({ kit }: { kit: Kit }) {
  return <span className="kit" style={{ background: kit.shirt }}><i style={{ background: kit.detail }} /></span>;
}

export function StatBar({ v }: { v: number }) {
  return <div className="stat-bar"><i style={{ width: `${v * 10}%` }} /></div>;
}

export function colorDistance(a: string, b: string) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const d = (s: number) => ((pa >> s) & 255) - ((pb >> s) & 255);
  return Math.sqrt(d(16) ** 2 + d(8) ** 2 + d(0) ** 2);
}

/** Carga la letra del juego antes de dibujar, sin esperar más de un momento: si tarda o falla, se juega igual. */
export async function loadGameFont() {
  try {
    const f = Promise.all([document.fonts.load('8px Silkscreen'), document.fonts.load('16px Silkscreen')]);
    await Promise.race([f, new Promise((r) => setTimeout(r, 1500))]);
  } catch { /* sigue con la letra del sistema */ }
}

/**
 * Pausa sola: al salir de la app (llamada, cambiar de app, bloquear el móvil, el «atrás» de Android) o al girar el móvil
 * en vertical, el partido se para y sale la pausa, en vez de seguir a ciegas debajo del aviso de girar. Devuelve la
 * limpieza, para useEffect.
 */
export function autoPause(get: () => { paused: boolean; finished: boolean } | null, open: () => void) {
  const portrait = window.matchMedia('(orientation: portrait) and (max-width: 900px)');
  const check = () => {
    const m = get();
    if (!m || m.paused || m.finished) return;
    if (document.visibilityState === 'hidden' || portrait.matches) { m.paused = true; open(); }
  };
  document.addEventListener('visibilitychange', check);
  portrait.addEventListener?.('change', check);
  // si el partido empieza con el móvil en vertical (el partido se crea un momento después de entrar)
  const t = setTimeout(check, 1500);
  return () => {
    clearTimeout(t);
    document.removeEventListener('visibilitychange', check);
    portrait.removeEventListener?.('change', check);
  };
}

export async function goFullscreen() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (o?.lock) await o.lock('landscape').catch(() => {});
  } catch { /* iOS no lo soporta: se usa el overlay de rotación */ }
}
