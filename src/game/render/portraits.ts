/**
 * Retratos pixel art de los internacionales que salen en el tercer tiempo, dibujados a mano mirando fotos suyas
 * (Wikimedia Commons). No se usa ninguna foto en el juego: solo rasgos (piel, pelo, barba, forma de la cara).
 */
export const PORTRAIT_W = 32, PORTRAIT_H = 36;

interface Bust {
  /** Medio ancho de la cabeza por fila, de la coronilla a la barbilla. */
  head: number[];
  skin: [string, string, string]; // luz, base, sombra
  neck: number;
  shoulders: number;
  brow: string; browW: number;
  hair?: { color: string; light: string; rows: number; /** Entradas: filas en las que el pelo solo queda en los lados. */ side: number; up: number };
  beard?: { color: string; light: string; from: number; moustache: boolean };
  smile: boolean;
}

/** club: el equipo en el que juega (dicho como equipo: «Stade» parecía un estadio). */
export interface Star { name: string; role: string; club: string; bust: Bust }

const WIDE = [5, 7, 8, 9, 9, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 9, 9, 8, 7, 5];
const LONG = [4, 6, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 7, 7, 6, 6, 5, 3];

export const STARS: Star[] = [
  {
    name: 'Jon Zabala', role: 'CAPITÁN DE ESPAÑA · PILAR', club: 'EQUIPO: PAU · TOP 14',
    bust: {
      head: WIDE, skin: ['#F0C6A4', '#E0AC88', '#BC8563'], neck: 8, shoulders: 15, brow: '#2A1C16', browW: 4,
      hair: { color: '#4A372D', light: '#6B5345', rows: 3, side: 8, up: 0 }, beard: { color: '#3A2820', light: '#5A4032', from: 13, moustache: true }, smile: true,
    },
  },
  {
    name: 'Joel Merkler', role: 'PILAR DE ESPAÑA', club: 'EQUIPO: TOULOUSE · TOP 14',
    bust: {
      head: WIDE, skin: ['#FBE0D0', '#F0C3AE', '#CF9882'], neck: 9, shoulders: 15, brow: '#C79A62', browW: 3,
      beard: { color: '#C08A4E', light: '#DDB377', from: 14, moustache: true }, smile: false,
    },
  },
  {
    name: 'Samuel Ezeala', role: 'TRES CUARTOS DE ESPAÑA', club: 'EQUIPO: STADE FRANÇAIS (PARÍS) · TOP 14',
    bust: {
      head: LONG, skin: ['#8A5A3E', '#6E452E', '#4C2D1D'], neck: 5, shoulders: 13, brow: '#17110E', browW: 3,
      hair: { color: '#17110E', light: '#33261F', rows: 4, side: 7, up: 2 }, smile: true,
    },
  },
];

export const starOf = (name: string) => STARS.find((s) => s.name === name) ?? null;

const cache = new Map<string, HTMLCanvasElement>();

export function portrait(s: Star, shirt: string, detail: string): HTMLCanvasElement {
  const key = `${s.name}|${shirt}|${detail}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = PORTRAIT_W; c.height = PORTRAIT_H;
  const g = c.getContext('2d')!;
  const px = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const b = s.bust, X = 16, Y = 4;
  const [hi, sk, lo] = b.skin;
  const n = b.head.length;
  // hombros y cuello de la camiseta
  for (let i = 0; i < 9; i++) {
    const w = Math.min(b.shoulders, b.neck + 2 + i * 3);
    px(X - w - 1, 27 + i, w * 2 + 2, 1, '#101010');
    px(X - w, 27 + i, w * 2, 1, shirt);
    px(X + w - 3, 27 + i, 3, 1, 'rgba(0,0,0,0.22)');
  }
  px(X - b.neck - 1, 21, b.neck * 2 + 2, 8, '#101010');
  px(X - b.neck, 21, b.neck * 2, 8, lo);
  px(X - b.neck, 23, b.neck, 6, sk);
  px(X - b.neck - 1, 28, b.neck * 2 + 2, 2, detail);
  px(X - b.neck + 2, 30, b.neck * 2 - 4, 1, detail);
  // orejas
  const hw = Math.max(...b.head);
  px(X - hw - 2, Y + 9, 3, 6, '#101010'); px(X + hw - 1, Y + 9, 3, 6, '#101010');
  // cabeza: contorno, piel y sombra a la derecha
  b.head.forEach((w, i) => px(X - w - 1, Y + i, w * 2 + 2, 1, '#101010'));
  px(X - b.head[0], Y - 1, b.head[0] * 2, 1, '#101010');
  px(X - b.head[n - 1], Y + n, b.head[n - 1] * 2, 1, '#101010');
  b.head.forEach((w, i) => { px(X - w, Y + i, w * 2, 1, sk); px(X + w - 2, Y + i, 2, 1, lo); });
  px(X - hw - 1, Y + 10, 1, 4, sk); px(X + hw, Y + 10, 1, 4, lo);
  // pelo
  const h = b.hair;
  if (h) {
    for (let i = -h.up; i < h.side; i++) {
      const w = b.head[Math.max(0, i)] + (i < 0 ? i : 0) + (h.up && i >= 0 && i < 4 ? 1 : 0);
      if (i < h.rows) {
        px(X - w - (h.up ? 1 : 0), Y + i, w * 2 + (h.up ? 2 : 0), 1, '#101010');
        px(X - w, Y + i, w * 2, 1, h.color);
        for (let k = -w + 1 + ((i + 8) % 2); k < w - 2; k += 3) px(X + k, Y + i, 1, 1, h.light);
      } else { const e = i < h.side - 2 ? 2 : 1; px(X - w, Y + i, e, 1, h.color); px(X + w - e, Y + i, e, 1, h.color); }
    }
  } else {
    // calva: brillo
    px(X - 4, Y + 1, 5, 1, hi); px(X - 6, Y + 2, 6, 2, hi); px(X - 5, Y + 2, 2, 1, '#FFFFFF');
  }
  px(X - 5, Y + 6, 7, 1, hi);
  // cejas, ojos y nariz
  px(X - 2 - b.browW, Y + 8, b.browW, 1, b.brow); px(X + 2, Y + 8, b.browW, 1, b.brow);
  px(X - 5, Y + 10, 3, 1, '#FFFFFF'); px(X + 2, Y + 10, 3, 1, '#FFFFFF');
  px(X - 4, Y + 10, 1, 1, '#1A1210'); px(X + 3, Y + 10, 1, 1, '#1A1210');
  px(X - 5, Y + 9, 3, 1, lo); px(X + 2, Y + 9, 3, 1, lo);
  px(X - 1, Y + 10, 1, 4, hi); px(X, Y + 10, 1, 4, lo); px(X - 2, Y + 13, 4, 1, lo);
  // barba y boca
  const bd = b.beard;
  if (bd) {
    for (let i = bd.from - 3; i < n; i++) {
      const w = b.head[i];
      if (i < bd.from) { px(X - w, Y + i, 1, 1, bd.color); px(X + w - 1, Y + i, 1, 1, bd.color); continue; }
      const inner = i < 17 ? Math.max(0, 6 - (i - bd.from)) : 0; // mejillas al aire
      if (inner) { px(X - w, Y + i, w - inner, 1, bd.color); px(X + inner, Y + i, w - inner, 1, bd.color); } else px(X - w, Y + i, w * 2, 1, bd.color);
      for (let k = -w + 1 + (i % 2); k < w - 1; k += 2) if (Math.abs(k) >= inner) px(X + k, Y + i, 1, 1, bd.light);
    }
    if (bd.moustache) px(X - 4, Y + 15, 8, 1, bd.color);
  }
  if (b.smile) { px(X - 3, Y + 16, 6, 1, '#FFFFFF'); px(X - 4, Y + 15, 1, 1, '#7A3B32'); px(X + 3, Y + 15, 1, 1, '#7A3B32'); px(X - 3, Y + 17, 6, 1, '#9A4F45'); }
  else { px(X - 3, Y + 16, 6, 1, '#8E463D'); px(X - 2, Y + 17, 4, 1, '#C97B6D'); }
  cache.set(key, c);
  return c;
}
