import { COLORS, FIELD_W, FONT, PX_X, PX_Y, PX_Z, SKEW, TOP, WORLD_H, WORLD_W, X_MIN, X_MAX, wx, wy, POST_HALF, CROSSBAR, POST_H } from '../constants';
import { mulberry32 } from '../rng';

export interface StadiumTheme {
  homeName: string;
  homeTla: string;
  isCeferino: boolean;
  crowdColors: string[];
  awayCrowdColors: string[];
  boards: string[];
  padColor: string;
}

/** Prerenderiza el campo completo (césped, líneas, gradas, cartelería) en un canvas offscreen. */
export function buildStadium(theme: StadiumTheme): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = WORLD_W;
  c.height = WORLD_H;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const rnd = mulberry32(1234);

  // Fondo (exterior)
  ctx.fillStyle = COLORS.grassOut;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // ---- Gradas (capa a) ----
  const standTop = 0, standBot = TOP - 12;
  ctx.fillStyle = '#3B3F4A';
  ctx.fillRect(0, standTop, WORLD_W, standBot);
  for (let row = 0; row < 7; row++) {
    const y = 3 + row * 4;
    ctx.fillStyle = row % 2 ? '#454A57' : '#4E5462';
    ctx.fillRect(0, y, WORLD_W, 3);
    for (let x = 0; x < WORLD_W; x += 3) {
      if (rnd() < 0.18) continue;
      const home = x < WORLD_W * 0.72;
      const pal = home ? theme.crowdColors : theme.awayCrowdColors;
      const col = pal[Math.floor(rnd() * pal.length)];
      ctx.fillStyle = ['#F1C9A5', '#C68C63', '#8D5A3B', '#EDBE9C'][Math.floor(rnd() * 4)];
      ctx.fillRect(x + 1, y - 1, 1, 1);
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Techo de la grada
  ctx.fillStyle = '#23262E';
  ctx.fillRect(0, 0, WORLD_W, 2);

  // ---- Cartelería lateral ----
  const boardY = standBot;
  ctx.fillStyle = '#0D0D12';
  ctx.fillRect(0, boardY, WORLD_W, 9);
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  let bx = 4, bi = 0;
  while (bx < WORLD_W) {
    const text = theme.boards[bi % theme.boards.length];
    const w = Math.ceil(ctx.measureText(text).width) + 12;
    const pink = bi % 2 === 0;
    ctx.fillStyle = pink ? COLORS.pink : '#FFFFFF';
    ctx.fillRect(bx, boardY + 1, w - 2, 7);
    ctx.fillStyle = pink ? '#FFFFFF' : COLORS.green;
    ctx.fillText(text, bx + 5, boardY + 1);
    bx += w;
    bi++;
  }
  // Pasillo entre cartelería y banda
  ctx.fillStyle = COLORS.grassOut;
  ctx.fillRect(0, boardY + 9, WORLD_W, 3);

  // ---- Césped por franjas (capa b) ----
  const stripeM = 5;
  for (let y0 = 0; y0 < FIELD_W; y0 += stripeM) {
    const band = (y0 / stripeM) % 2 === 0;
    ctx.fillStyle = band ? COLORS.grassDark : COLORS.grassLight;
    for (let py = Math.round(wy(y0)); py < Math.round(wy(y0 + stripeM)); py++) {
      const ym = (py - TOP) / PX_Y;
      const xL = wx(X_MIN + 4, ym), xR = wx(X_MAX - 4, ym);
      ctx.fillRect(Math.floor(xL), py, Math.ceil(xR - xL), 1);
    }
  }
  // Exterior de la banda cercana (zona banquillos)
  ctx.fillStyle = COLORS.grassOut;
  ctx.fillRect(0, Math.round(wy(FIELD_W)), WORLD_W, WORLD_H - Math.round(wy(FIELD_W)));

  // Moteado de ruido constante
  for (let i = 0; i < WORLD_W * WORLD_H * 0.05; i++) {
    const x = Math.floor(rnd() * WORLD_W), y = Math.floor(TOP - 2 + rnd() * (WORLD_H - TOP));
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(20,60,20,0.35)' : 'rgba(140,200,110,0.22)';
    ctx.fillRect(x, y, 1, 1);
  }

  // Ingoles con rayado diagonal
  const ingoal = (xa: number, xb: number) => {
    for (let py = Math.round(wy(0)); py < Math.round(wy(FIELD_W)); py++) {
      const ym = (py - TOP) / PX_Y;
      const l = Math.round(wx(xa, ym)), r = Math.round(wx(xb, ym));
      for (let px = l; px < r; px++) {
        if (((px + py) % 8) < 3) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(px, py, 1, 1); }
      }
    }
  };
  ingoal(-10, 0);
  ingoal(100, 110);

  // ---- Marcaje (capa c) ----
  ctx.fillStyle = COLORS.line;
  const lineX = (xm: number, dashed = false, from = 0, to = FIELD_W) => {
    for (let py = Math.round(wy(from)); py <= Math.round(wy(to)); py++) {
      if (dashed && Math.floor(py / 4) % 2 === 1) continue;
      const ym = (py - TOP) / PX_Y;
      ctx.fillRect(Math.round(wx(xm, ym)), py, 1, 1);
    }
  };
  const lineY = (ym: number, xa: number, xb: number, dashed = false) => {
    const py = Math.round(wy(ym));
    const l = Math.round(wx(xa, ym)), r = Math.round(wx(xb, ym));
    for (let px = l; px <= r; px++) {
      if (dashed && Math.floor(px / 5) % 2 === 1) continue;
      ctx.fillRect(px, py, 1, 1);
    }
  };
  lineY(0, -10, 110);
  lineY(FIELD_W, -10, 110);
  for (const x of [-10, 0, 100, 110]) lineX(x);
  lineX(50);
  lineX(22); lineX(78);
  lineX(40, true); lineX(60, true);
  lineX(5, true); lineX(95, true);
  // Discontinuas a 5 m y 15 m de la banda
  for (const ym of [5, 15, FIELD_W - 15, FIELD_W - 5]) lineY(ym, 0, 100, true);
  // Marca central
  lineY(35, 49, 51);

  // Rotulación local sobre el césped (medio campo)
  if (theme.isCeferino) {
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '16px Silkscreen, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GQJ', wx(50, 35) - 40, wy(35) - 8);
    ctx.fillText('GQJ', wx(50, 35) + 40, wy(35) - 8);
    ctx.restore();
  }

  // ---- Banquillos (banda cercana) ----
  const benchY = wy(FIELD_W) + 12;
  for (const [x0, col] of [[36, theme.padColor], [56, '#555B66']] as const) {
    const l = wx(x0, FIELD_W + 3), r = wx(x0 + 8, FIELD_W + 3);
    ctx.fillStyle = '#20232A';
    ctx.fillRect(Math.round(l), benchY + 10, Math.round(r - l), 6);
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(l), benchY + 9, Math.round(r - l), 1);
    ctx.fillStyle = '#6F7682';
    ctx.fillRect(Math.round(l), benchY + 14, Math.round(r - l), 2);
  }
  return c;
}

/**
 * Postes en H en proyección realista (vista lateral, igual que el campo): cada poste en su
 * sitio sobre la línea de ensayo (uno al fondo y otro más cerca), aunque se superpongan.
 */
export function drawPosts(ctx: CanvasRenderingContext2D, xLine: number, camX: number, camY: number, padColor: string) {
  const yFar = 35 - POST_HALF, yNear = 35 + POST_HALF;
  const fx = Math.round(wx(xLine, yFar) - camX), fy = Math.round(wy(yFar) - camY);
  const nx = Math.round(wx(xLine, yNear) - camX), ny = Math.round(wy(yNear) - camY);
  const h = Math.round(POST_H * PX_Z), bar = Math.round(CROSSBAR * PX_Z);
  // sombras
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(fx + 1, fy, 9, 1);
  ctx.fillRect(nx + 1, ny, 11, 2);
  // poste del fondo (algo más apagado)
  ctx.fillStyle = '#1A1A1A';
  ctx.fillRect(fx - 1, fy - h - 1, 4, h + 1);
  ctx.fillStyle = '#CFCFCF';
  ctx.fillRect(fx, fy - h, 2, h);
  // travesaño: une ambos postes a su altura real
  ctx.fillStyle = '#1A1A1A';
  ctx.fillRect(Math.min(fx, nx) - 1, fy - bar - 1, Math.abs(nx - fx) + 4, ny - fy + 3);
  ctx.fillStyle = '#EDEDED';
  ctx.fillRect(Math.min(fx, nx), fy - bar, Math.abs(nx - fx) + 2, ny - fy + 1);
  // poste cercano
  ctx.fillStyle = '#1A1A1A';
  ctx.fillRect(nx - 1, ny - h - 1, 4, h + 1);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(nx, ny - h, 2, h);
  // protecciones
  ctx.fillStyle = padColor;
  ctx.fillRect(fx - 1, fy - 5, 4, 5);
  ctx.fillRect(nx - 1, ny - 6, 4, 6);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(fx - 1, fy - 3, 4, 1);
  ctx.fillRect(nx - 1, ny - 4, 4, 1);
}

/** Persona del tercer tiempo (mini figura pixel). pose: 'grill' gira la carne, 'drink' bebe, 'talk' charla, 'serve' camarero. */
export interface Fan { x: number; y: number; skin: string; shirt: string; hair: string; pose: 'grill' | 'drink' | 'talk' | 'serve'; face: 1 | -1; ph: number }

export function drawFan(ctx: CanvasRenderingContext2D, sx: number, sy: number, f: Fan, t: number) {
  sx = Math.round(sx); sy = Math.round(sy);
  const bob = Math.sin(t * 3 + f.ph) > 0.85 ? 1 : 0; // pequeño salto de risa
  const y0 = sy - 13 - bob;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(sx - 3, sy, 7, 1);
  // contorno
  ctx.fillStyle = '#111';
  ctx.fillRect(sx - 3, y0 - 1, 7, 15 + bob);
  // piernas (vaqueros)
  ctx.fillStyle = '#2E4A7A';
  ctx.fillRect(sx - 2, y0 + 9, 2, 4 + bob);
  ctx.fillRect(sx + 1, y0 + 9, 2, 4 + bob);
  // cuerpo
  ctx.fillStyle = f.shirt;
  ctx.fillRect(sx - 2, y0 + 4, 5, 5);
  // cabeza
  ctx.fillStyle = f.skin;
  ctx.fillRect(sx - 2, y0, 5, 4);
  ctx.fillStyle = f.hair;
  ctx.fillRect(sx - 2, y0, 5, 1);
  ctx.fillRect(f.face > 0 ? sx - 2 : sx + 2, y0, 1, 2);
  ctx.fillStyle = '#141414';
  ctx.fillRect(sx + (f.face > 0 ? 1 : -1), y0 + 2, 1, 1);
  // brazos según pose
  const ax = f.face > 0 ? sx + 3 : sx - 3;
  ctx.fillStyle = f.skin;
  if (f.pose === 'grill') {
    const up = Math.sin(t * 5 + f.ph) > 0;
    ctx.fillRect(ax, y0 + (up ? 4 : 6), 1, 2);
    ctx.fillStyle = '#9A9A9A'; // pinzas
    ctx.fillRect(ax + f.face, y0 + (up ? 3 : 6), 1, 3);
  } else if (f.pose === 'drink') {
    const sip = Math.sin(t * 1.3 + f.ph) > 0.6;
    ctx.fillRect(ax, y0 + (sip ? 3 : 5), 1, 2);
    ctx.fillStyle = '#F2B632'; // caña
    ctx.fillRect(ax + f.face, y0 + (sip ? 2 : 4), 1, 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ax + f.face, y0 + (sip ? 2 : 4), 1, 1);
  } else if (f.pose === 'serve') {
    ctx.fillRect(ax, y0 + 5, 1, 2);
    ctx.fillStyle = '#FFFFFF'; // delantal
    ctx.fillRect(sx - 1, y0 + 6, 3, 3);
  } else {
    const wave = Math.sin(t * 4 + f.ph) > 0.3;
    ctx.fillRect(ax, y0 + (wave ? 3 : 5), 1, 2);
  }
}

/** Caseta bar de madera con toldo rosa y blanco (junto al asado). */
export function drawBarHut(ctx: CanvasRenderingContext2D, sx: number, sy: number, t: number) {
  sx = Math.round(sx); sy = Math.round(sy);
  const w = 38, h = 22, x0 = sx - w / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x0 + 2, sy, w, 2);
  // caseta
  ctx.fillStyle = '#111';
  ctx.fillRect(x0 - 1, sy - h - 1, w + 2, h + 1);
  ctx.fillStyle = '#7A4B26';
  ctx.fillRect(x0, sy - h, w, h);
  ctx.fillStyle = '#6A3F1F';
  for (let x = x0 + 3; x < x0 + w; x += 4) ctx.fillRect(x, sy - h, 1, h);
  // hueco del mostrador (interior oscuro)
  ctx.fillStyle = '#2A1A10';
  ctx.fillRect(x0 + 3, sy - h + 5, w - 6, 8);
  // botellas en la estantería
  const bott = ['#2E7D32', '#C62828', '#F2B632', '#1E88E5', '#2E7D32', '#F2B632'];
  for (let i = 0; i < 6; i++) { ctx.fillStyle = bott[i]; ctx.fillRect(x0 + 6 + i * 5, sy - h + 6, 2, 3); }
  // camarero tras la barra (secando un vaso)
  const bx = sx - 4 + Math.round(Math.sin(t * 0.7) * 6);
  ctx.fillStyle = '#111111'; ctx.fillRect(bx - 2, sy - h + 9, 5, 5);
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(bx - 1, sy - h + 11, 3, 3);
  ctx.fillStyle = '#F1C9A5'; ctx.fillRect(bx - 2, sy - h + 5, 5, 4);
  ctx.fillStyle = '#1A1A1A'; ctx.fillRect(bx - 2, sy - h + 5, 5, 1); ctx.fillRect(bx + 1, sy - h + 7, 1, 1);
  ctx.fillStyle = '#CFE8FF'; ctx.fillRect(bx + 3, sy - h + 10 - (Math.sin(t * 4) > 0 ? 1 : 0), 2, 2);
  // barra
  ctx.fillStyle = '#A8703A';
  ctx.fillRect(x0 - 2, sy - 9, w + 4, 2);
  ctx.fillStyle = '#111';
  ctx.fillRect(x0 - 2, sy - 7, w + 4, 1);
  // toldo a rayas
  for (let i = 0; i < w + 6; i += 3) {
    ctx.fillStyle = (i / 3) % 2 ? '#FFFFFF' : COLORS.pink;
    ctx.fillRect(x0 - 3 + i, sy - h - 5, 3, 5);
    ctx.fillRect(x0 - 3 + i, sy - h, 3, ((i / 3) % 2) ? 1 : 2);
  }
  ctx.fillStyle = '#111';
  ctx.fillRect(x0 - 3, sy - h - 6, w + 6, 1);
  // cartel BAR con luz parpadeante
  const on = Math.sin(t * 2.2) > -0.8;
  ctx.fillStyle = '#111';
  ctx.fillRect(sx - 10, sy - h - 15, 20, 9);
  ctx.fillStyle = on ? '#FFD54F' : '#8A6A1A';
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  ctx.fillText('BAR', sx - 8, sy - h - 15);
  // barril y nevera
  ctx.fillStyle = '#111';
  ctx.fillRect(x0 + w + 1, sy - 9, 8, 9);
  ctx.fillStyle = '#8B5A2B';
  ctx.fillRect(x0 + w + 2, sy - 8, 6, 8);
  ctx.fillStyle = '#555';
  ctx.fillRect(x0 + w + 2, sy - 6, 6, 1);
  ctx.fillRect(x0 + w + 2, sy - 3, 6, 1);
}

/** Asado / barbacoa del tercer tiempo (animado: brasas y humo). */
export function drawBBQ(ctx: CanvasRenderingContext2D, sx: number, sy: number, t: number) {
  sx = Math.round(sx); sy = Math.round(sy);
  // patas
  ctx.fillStyle = '#2A2A2A';
  ctx.fillRect(sx - 9, sy - 5, 1, 5);
  ctx.fillRect(sx + 8, sy - 5, 1, 5);
  // parrilla
  ctx.fillStyle = '#3A3A3A';
  ctx.fillRect(sx - 10, sy - 9, 20, 4);
  ctx.fillStyle = '#555';
  ctx.fillRect(sx - 10, sy - 10, 20, 1);
  // brasas animadas
  for (let i = 0; i < 18; i++) {
    const f = Math.sin(t * 6 + i * 1.7) * 0.5 + 0.5;
    ctx.fillStyle = f > 0.66 ? '#FFD54F' : f > 0.33 ? '#FF7A1A' : '#C62828';
    ctx.fillRect(sx - 9 + i, sy - 9 + ((i * 7) % 2), 1, 1);
  }
  // chorizos y panceta
  ctx.fillStyle = '#9C2B1F';
  for (let i = 0; i < 4; i++) ctx.fillRect(sx - 8 + i * 4, sy - 12, 3, 1);
  ctx.fillStyle = '#E8B4A0';
  ctx.fillRect(sx + 4, sy - 12, 4, 1);
  // cartel
  ctx.fillStyle = '#5D3A1A';
  ctx.fillRect(sx + 12, sy - 14, 1, 14);
  ctx.fillStyle = COLORS.pink;
  ctx.fillRect(sx + 8, sy - 20, 22, 7);
  ctx.fillStyle = '#FFF';
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  ctx.fillText('3er T', sx + 9, sy - 21);
}

export interface Smoke { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number }

export function updateSmoke(list: Smoke[], originX: number, originY: number, dt: number, rnd: () => number) {
  if (rnd() < dt * 14) list.push({ x: originX + (rnd() - 0.5) * 16, y: originY - 12, vx: (rnd() - 0.3) * 4, vy: -8 - rnd() * 6, life: 0, max: 2 + rnd() * 1.5, r: 1 + rnd() * 2 });
  for (const s of list) { s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx += 3 * dt; s.r += dt * 1.6; }
  for (let i = list.length - 1; i >= 0; i--) if (list[i].life > list[i].max) list.splice(i, 1);
}

export function drawSmoke(ctx: CanvasRenderingContext2D, list: Smoke[], camX: number, camY: number) {
  for (const s of list) {
    const a = 0.35 * (1 - s.life / s.max);
    ctx.fillStyle = `rgba(210,210,210,${a.toFixed(3)})`;
    const r = Math.round(s.r);
    ctx.fillRect(Math.round(s.x - camX - r), Math.round(s.y - camY - r), r * 2, r * 2);
  }
}

/** Marcador del estadio sobre la grada. */
export function drawScoreboard(ctx: CanvasRenderingContext2D, x: number, y: number, title: string, line: string) {
  x = Math.round(x); y = Math.round(y);
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  const w = Math.max(ctx.measureText(title).width, ctx.measureText(line).width) + 10;
  ctx.fillStyle = '#111';
  ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 22);
  ctx.fillStyle = '#1C1C1C';
  ctx.fillRect(x - w / 2, y, w, 20);
  ctx.fillStyle = COLORS.pink;
  ctx.textAlign = 'center';
  ctx.fillText(title, x, y);
  ctx.fillStyle = '#FFD54F';
  ctx.fillText(line, x, y + 10);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#333';
  ctx.fillRect(x - 2, y + 21, 4, 6);
}

export { PX_X, SKEW };
