import type { Appearance, HairColor, Kit, SkinTone } from '../../data/types';

/**
 * Generador procedural de sprites pixel art (paleta reducida, vista cenital-lateral).
 * Combina complexión (height/build) con rasgos (piel, pelo, barba, casco, ojos).
 */

export const SKIN: Record<SkinTone, string> = {
  fair: '#F6D5C0', light: '#EDBE9C', 'light-medium': '#DFA883', medium: '#C68C63', tan: '#A66E49', dark: '#6E452E',
};
export const HAIR: Record<HairColor, string> = {
  none: '#000000', black: '#1D1A1A', 'dark-brown': '#3A2416', brown: '#6A4024', 'light-brown': '#9B6B3E', blond: '#E9C66B', gray: '#A3A3A3', 'salt-pepper': '#6F6A66', 'gray-brown': '#7E6E5E', red: '#B5532A',
};

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * f)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * f)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * f)));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
function mix(a: string, b: string, t: number): string {
  const na = parseInt(a.slice(1), 16), nb = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round((((na >> s) & 255) * (1 - t)) + (((nb >> s) & 255) * t));
  return '#' + ((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1);
}
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

export interface SpriteSet {
  w: number;
  h: number;
  right: HTMLCanvasElement[]; // [stand, run1, run2, down, back, celebrate]
  left: HTMLCanvasElement[];
}

export const FRAME = { STAND: 0, RUN1: 1, RUN2: 2, DOWN: 3, BACK: 4, CHEER: 5 } as const;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

interface Opts { headgear: boolean; outline?: boolean }

function drawBody(ctx: CanvasRenderingContext2D, ap: Appearance, kit: Kit, frame: number, opts: Opts, W: number, H: number) {
  const px = (x: number, y: number, c: string, w = 1, h = 1) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const skin = SKIN[ap.skinTone] || SKIN.light;
  const skinD = shade(skin, 0.82);
  const heavy = ap.build === 'heavy';
  const legLen = ap.height === 'short' ? 2 : ap.height === 'medium' ? 3 : 4;
  // Grande = fuerte, no gordo: hombros anchos, cintura estrecha (forma de V), brazos y muslos gruesos,
  // trapecios marcados y cabeza de tamaño normal.
  const torsoW = heavy ? 8 : 6;
  const waistW = heavy ? 6 : torsoW;
  const headW = 5;
  const cx = Math.floor(W / 2);
  const back = frame === FRAME.BACK;
  const cheer = frame === FRAME.CHEER;

  // Filas desde abajo
  const bootY = H - 1;
  const legTop = bootY - legLen;
  const shortsY = legTop - 2;
  const torsoY = shortsY - 4;
  const headY = torsoY - 4;

  const shirt = kit.shirt, detail = kit.detail;
  const shirtD = shade(shirt, 0.8);
  const shortsC = kit.shorts;
  const socks = kit.socks;

  // Piernas (animación de carrera)
  let lx = cx - 2, rx = cx + 1;
  let lOff = 0, rOff = 0;
  if (frame === FRAME.RUN1) { lOff = -1; rOff = 1; }
  if (frame === FRAME.RUN2) { lOff = 1; rOff = -1; }
  for (let i = 0; i < legLen; i++) {
    const y = legTop + i;
    const top = i === 0 && legLen > 2;
    const sockBand = (i === (legLen > 2 ? 1 : 0));
    const lc = top ? skin : sockBand ? detail : socks;
    const rc = top ? skinD : sockBand ? detail : shade(socks, 0.85);
    const ld = i >= legLen - 2 ? lOff : 0, rd = i >= legLen - 2 ? rOff : 0;
    if (heavy && i === 0) {
      // Muslos de delantero
      px(lx - 1 + ld, y, lc, 3, 1);
      px(rx + rd, y, rc, 3, 1);
    } else {
      px(lx + ld, y, lc, 2, 1);
      px(rx + rd, y, rc, 2, 1);
    }
  }
  // Rodilleras negras (solo quien las lleva en su ficha): justo bajo el muslo
  if (ap.kneePads && legLen > 2) {
    px(lx, legTop + 1, '#151515', 2, 1);
    px(rx, legTop + 1, '#151515', 2, 1);
  }
  px(lx + lOff - (lOff < 0 ? 0 : 0), bootY, '#141414', 2, 1);
  px(rx + rOff, bootY, '#141414', 2, 1);

  // Pantalón
  const sx = cx - Math.floor(torsoW / 2);
  const wx = cx - Math.floor(waistW / 2);
  px(wx, shortsY, shortsC, waistW, 2);
  if (heavy) { px(wx - 1, shortsY + 1, shortsC, 1, 1); px(wx + waistW, shortsY + 1, shortsC, 1, 1); }
  px(cx - 0, shortsY + 1, shade(shortsC, 0.8), 1, 1);

  // Torso
  if (heavy) {
    px(sx, torsoY, shirt, torsoW, 2);            // pecho y hombros
    px(wx, torsoY + 2, shirt, waistW, 1);        // cintura
    px(wx, torsoY + 3, shirtD, waistW, 1);
    px(sx, torsoY, shade(shirt, 1.12), 1, 1);    // deltoides con brillo
    px(sx + torsoW - 1, torsoY, shirtD, 1, 1);
    px(cx - 3, torsoY - 1, shirt, 1, 1);         // trapecios
    px(cx + 2, torsoY - 1, shirtD, 1, 1);
  } else {
    px(sx, torsoY, shirt, torsoW, 4);
    px(sx, torsoY + 3, shirtD, torsoW, 1);
  }
  // Franja / aro de detalle
  px(sx, torsoY + 1, detail, torsoW, 1);
  if (!back) px(cx - 1, torsoY, detail, 2, 1); // cuello
  else px(cx - 1, torsoY + 2, detail, 2, 1); // dorsal estilizado

  // Brazos
  const armY = cheer ? torsoY - 3 : torsoY;
  const runSwing = frame === FRAME.RUN1 ? 1 : frame === FRAME.RUN2 ? -1 : 0;
  if (heavy) {
    // Brazos de 2 px con bíceps
    if (cheer) {
      px(sx - 2, torsoY - 3, skin, 2, 3); px(sx - 2, torsoY, shirt, 2, 1);
      px(sx + torsoW, torsoY - 3, skinD, 2, 3); px(sx + torsoW, torsoY, shirtD, 2, 1);
    } else {
      px(sx - 2, armY, shirt, 2, 1);
      px(sx - 2, armY + 1 + Math.max(0, runSwing), skin, 2, 1);
      px(sx - 1, armY + 2 + Math.max(0, runSwing), skinD, 1, 1);
      px(sx + torsoW, armY, shirtD, 2, 1);
      px(sx + torsoW, armY + 1 + Math.max(0, -runSwing), skinD, 2, 1);
      px(sx + torsoW, armY + 2 + Math.max(0, -runSwing), shade(skinD, 0.9), 1, 1);
    }
  } else if (cheer) {
    px(sx - 1, torsoY - 3, skin, 1, 3); px(sx - 1, torsoY, shirt, 1, 1);
    px(sx + torsoW, torsoY - 3, skin, 1, 3); px(sx + torsoW, torsoY, shirt, 1, 1);
  } else {
    px(sx - 1, armY, shirt, 1, 1);
    px(sx - 1, armY + 1 + Math.max(0, runSwing), skin, 1, 2);
    px(sx + torsoW, armY, shirtD, 1, 1);
    px(sx + torsoW, armY + 1 + Math.max(0, -runSwing), skinD, 1, 2);
  }

  // Cabeza
  const hx = cx - Math.floor(headW / 2);
  px(hx, headY, skin, headW, 4);
  px(hx, headY + 3, skinD, 1, 1);
  const front = hx + headW - 1; // mirando a la derecha

  const hc = HAIR[ap.hair.color] || HAIR.black;
  const hcD = shade(hc, 0.75);
  const fc = HAIR[ap.facialHair.color] || hc;
  const style = ap.hair.style;

  if (back) {
    // Vista de espaldas: nuca cubierta por pelo salvo calvos
    if (style !== 'bald' && style !== 'buzz') {
      px(hx, headY, hc, headW, 3);
      if (style === 'long' || style === 'mullet') px(hx, headY + 3, hc, headW, 2);
      if (style === 'medium-long') px(hx, headY + 3, hc, headW, 1);
    } else if (style === 'buzz') {
      px(hx, headY, mix(skin, '#1d1a1a', 0.45), headW, 2);
    } else {
      px(hx + 1, headY, shade(skin, 1.08), 2, 1);
    }
    if (opts.headgear && ap.headgear) px(hx, headY, ap.headgear.color, headW, 2);
    return;
  }

  // Pelo
  switch (style) {
    case 'bald':
      px(hx + 1, headY, shade(skin, 1.1), 2, 1);
      break;
    case 'buzz':
      px(hx, headY, mix(skin, '#1d1a1a', 0.45), headW, 1);
      px(hx, headY + 1, mix(skin, '#1d1a1a', 0.35), 1, 1);
      break;
    case 'receding':
      px(hx, headY, hc, headW - 2, 1);
      px(hx, headY + 1, hc, 1, 1);
      break;
    case 'fringe':
      px(hx, headY - 1, hc, headW, 1);
      px(hx, headY, hc, headW, 1);
      px(front - 1, headY + 1, hc, 2, 1);
      px(hx, headY + 1, hc, 1, 1);
      break;
    case 'curly':
      for (let i = 0; i < headW + 1; i += 2) px(hx - 1 + i, headY - 1, hc, 1, 1);
      px(hx - 1, headY, hc, headW + 2, 1);
      px(hx, headY - 1, hcD, headW, 1);
      px(hx - 1, headY + 1, hc, 1, 2);
      px(front, headY + 1, hc, 1, 1);
      break;
    case 'curtains':
      px(hx, headY - 1, hc, headW, 1);
      px(hx, headY, hc, headW, 1);
      px(hx + Math.floor(headW / 2), headY, skin, 1, 1);
      px(hx, headY + 1, hc, 1, 2);
      px(front, headY + 1, hc, 1, 1);
      break;
    case 'long':
      px(hx, headY - 1, hc, headW, 1);
      px(hx - 1, headY, hc, headW + 1, 1);
      px(hx - 1, headY + 1, hc, 2, 4);
      px(hx - 1, headY + 5, hcD, 2, 1);
      break;
    case 'medium-long':
      px(hx, headY - 1, hc, headW, 1);
      px(hx - 1, headY, hc, headW + 1, 1);
      px(hx - 1, headY + 1, hc, 2, 3);
      break;
    case 'mullet':
      px(hx, headY - 1, hc, headW - 1, 1);
      px(hx, headY, hc, headW, 1);
      px(hx - 1, headY + 1, hc, 1, 4);
      px(hx, headY + 2, hcD, 1, 1);
      break;
    case 'short':
    default:
      px(hx, headY - 1, hc, headW, 1);
      px(hx, headY, hc, headW, 1);
      px(hx, headY + 1, hc, 1, 1);
      break;
  }

  // Ojos
  const eye = ap.eyes === 'blue' ? '#5E7E9E' : ap.eyes === 'green' ? '#4E7A5E' : '#141414';
  px(front - 1, headY + 1, eye, 1, 1);
  if (headW >= 5) px(front - 3, headY + 1, eye, 1, 1);

  // Vello facial
  const f = ap.facialHair.style;
  const stub = mix(skin, fc, 0.5);
  switch (f) {
    case 'stubble':
      px(hx + 1, headY + 3, stub, headW - 1, 1);
      break;
    case 'light-beard':
      for (let i = 1; i < headW; i += 2) px(hx + i, headY + 3, fc, 1, 1);
      px(hx + 1, headY + 2, stub, 1, 1);
      break;
    case 'beard':
      px(hx + 1, headY + 3, fc, headW - 1, 1);
      px(hx + 1, headY + 2, fc, 1, 1);
      break;
    case 'full-beard':
      px(hx + 1, headY + 2, fc, 1, 1);
      px(hx + 1, headY + 3, fc, headW - 1, 1);
      px(hx + 2, headY + 4, fc, headW - 2, 1);
      px(front - 1, headY + 2, fc, 2, 1);
      break;
    case 'long-beard':
      px(hx + 1, headY + 2, fc, 1, 1);
      px(hx + 1, headY + 3, fc, headW - 1, 1);
      px(hx + 1, headY + 4, fc, headW - 1, 1);
      px(hx + 2, headY + 5, fc, headW - 2, 1);
      px(hx + 3, headY + 6, shade(fc, 0.85), headW - 3, 1);
      break;
    case 'goatee':
      px(front - 1, headY + 3, fc, 2, 1);
      px(front - 1, headY + 4, fc, 1, 1);
      break;
    case 'moustache':
      px(front - 2, headY + 2, fc, 3, 1);
      break;
    case 'goatee-moustache':
      px(front - 2, headY + 2, fc, 3, 1);
      px(front - 1, headY + 3, fc, 2, 1);
      px(front - 1, headY + 4, fc, 1, 1);
      break;
    default:
      break;
  }

  // Casco (melé/scrum cap)
  if (opts.headgear && ap.headgear) {
    const c = ap.headgear.color;
    px(hx - 1, headY - 1, c, headW + 1, 2);
    px(hx - 1, headY + 1, c, 1, 2);
    px(hx, headY + 3, shade(c, 0.7), 1, 1);
  }
}

const cache = new Map<string, SpriteSet>();

export function spriteKey(id: string, kit: Kit, headgear: boolean) {
  return `${id}|${kit.shirt}|${kit.detail}|${kit.shorts}|${headgear ? 1 : 0}`;
}

export function makeSprite(key: string, ap: Appearance, kit: Kit, headgear: boolean): SpriteSet {
  const cached = cache.get(key);
  if (cached) return cached;
  const W = 14;
  const legLen = ap.height === 'short' ? 2 : ap.height === 'medium' ? 3 : 4;
  const H = legLen + 13; // botas(1)+piernas+pantalón(2)+torso(4)+cabeza(4)+margen pelo(2)
  const right: HTMLCanvasElement[] = [];
  for (const frame of [FRAME.STAND, FRAME.RUN1, FRAME.RUN2, -1, FRAME.BACK, FRAME.CHEER]) {
    const c = canvas(W, H);
    const ctx = c.getContext('2d')!;
    if (frame === -1) { right.push(c); continue; }
    drawBody(ctx, ap, kit, frame, { headgear }, W, H);
    outline(c);
    right.push(c);
  }
  // DOWN: sprite tumbado (rotado 90º)
  const down = canvas(H, W);
  const dctx = down.getContext('2d')!;
  dctx.translate(H, 0);
  dctx.rotate(Math.PI / 2);
  dctx.drawImage(right[FRAME.STAND], 0, 0);
  right[FRAME.DOWN] = down;
  const left = right.map((c) => {
    const f = canvas(c.width, c.height);
    const fx = f.getContext('2d')!;
    fx.translate(c.width, 0);
    fx.scale(-1, 1);
    fx.drawImage(c, 0, 0);
    return f;
  });
  const set = { w: W, h: H, right, left };
  cache.set(key, set);
  return set;
}

/** Contorno oscuro de 1px para legibilidad sobre el césped. */
function outline(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!;
  const { width: w, height: h } = c;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const out = ctx.createImageData(w, h);
  const o = out.data;
  const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (d[i + 3] > 0) { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = 255; continue; }
    if (a(x - 1, y) || a(x + 1, y) || a(x, y - 1) || a(x, y + 1)) { o[i] = 16; o[i + 1] = 20; o[i + 2] = 16; o[i + 3] = 150; }
  }
  ctx.putImageData(out, 0, 0);
}

/** Retrato ampliado para menús (canvas escalado con nearest neighbour). */
export function renderPortrait(target: HTMLCanvasElement, ap: Appearance, kit: Kit, scale = 4, frame: number = FRAME.STAND) {
  const set = makeSprite('portrait|' + JSON.stringify(ap) + kit.shirt + kit.detail + kit.shorts, ap, kit, !!ap.headgear);
  const ctx = target.getContext('2d')!;
  target.width = set.w * scale;
  target.height = set.h * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(set.right[frame], 0, 0, set.w * scale, set.h * scale);
}

export function clearSpriteCache() { cache.clear(); }
