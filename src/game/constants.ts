// Resolución lógica y proyección del mundo (metros -> píxeles)
/** Ancho base de la vista. */
export const BASE_VIEW_W = 480;
/**
 * Ancho lógico de la vista: 480 de base y más en pantallas alargadas (los móviles de 19,5:9), para que
 * el partido llene la pantalla sin bandas negras a los lados. El alto es siempre 270.
 */
export let VIEW_W = BASE_VIEW_W;
export const VIEW_H = 270;
/** Ajusta el ancho lógico a la proporción de la zona de juego (px CSS). Entre 480 y 640, par. */
export function fitViewTo(w: number, h: number) {
  if (!(w > 0 && h > 0)) return;
  VIEW_W = Math.max(BASE_VIEW_W, Math.min(640, Math.round((VIEW_H * w) / h / 2) * 2));
}
/** Vuelve al ancho base (escenas que se dibujan a 480). */
export function resetViewWidth() { VIEW_W = BASE_VIEW_W; }
export const HUD_H = 18;
export const PLAY_H = VIEW_H - HUD_H; // 252

export const FIELD_LEN = 100; // entre líneas de ensayo
export const INGOAL = 10;
export const FIELD_W = 70;

export const X_MIN = -26; // metros (zona tras el balón muerto izquierdo)
export const X_MAX = 130; // espacio para el asado tras los palos derechos
export const PX_X = 9; // px por metro a lo largo del campo
export const PX_Y = 3.4; // px por metro a lo ancho (compresión cenital-lateral)
export const PX_Z = 3.2; // px por metro de altura
export const SKEW = 0; // sin inclinación: líneas del campo verticales y rectas
export const TOP = 46; // px de gradas por encima de la banda lejana
export const BOTTOM = 34; // px por debajo de la banda cercana (banquillos)

export const WORLD_W = Math.ceil((X_MAX - X_MIN) * PX_X + FIELD_W * SKEW);
export const WORLD_H = Math.ceil(TOP + FIELD_W * PX_Y + BOTTOM);

export function wx(x: number, y: number): number {
  return (x - X_MIN) * PX_X + (FIELD_W - y) * SKEW;
}
export function wy(y: number): number {
  return TOP + y * PX_Y;
}
/** Inversa: píxel de mundo -> metros (sobre el suelo). */
export function toMeters(px: number, py: number): { x: number; y: number } {
  const y = (py - TOP) / PX_Y;
  const x = (px - (FIELD_W - y) * SKEW) / PX_X + X_MIN;
  return { x, y };
}

export const POST_HALF = 2.8; // semiapertura de los palos (5,6 m)
export const CROSSBAR = 3.0;
export const POST_H = 11;

export const G = 9.8;

export const COLORS = {
  hudBg: '#050505',
  grassDark: '#2E7D32',
  grassLight: '#388E3C',
  grassOut: '#27692B',
  line: '#F4F4F4',
  pink: '#FF4FA3',
  green: '#1E7F43',
  lime: '#D9F99D',
  blueRing: '#4FC3F7',
  arrow: '#7CFC6A',
};

export const FONT = '8px Silkscreen, monospace';
export const FONT_BIG = '16px Silkscreen, monospace';
