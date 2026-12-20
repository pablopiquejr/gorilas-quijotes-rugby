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

  const standTop = 0, standBot = TOP - 12;
  const boardY = standBot;
  if (theme.isCeferino) {
    drawCeferinoSide(ctx, standBot, theme, rnd);
  } else {
    // ---- Gradas (capa a) ----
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

// ---------------------------------------------------------------------------
// Ceferino Toribio: campo de club, sin estadio. Una sola grada pequeña de hormigón (3 escalones,
// máximo 100 personas) en el medio campo; el resto de la banda, árboles y una barandilla.
export const CEF_STAND = { x0: 30, x1: 70 } as const; // metros a lo largo del campo
const CEF_ROWS = [17, 33]; // base (pies) de cada escalón, px de mundo: dos filas de cuerpo entero
const CEF_COL = 8; // px entre aficionados

function drawCeferinoSide(ctx: CanvasRenderingContext2D, standBot: number, theme: StadiumTheme, rnd: () => number) {
  // árboles al fondo
  ctx.fillStyle = '#2F5E2A';
  ctx.fillRect(0, 0, WORLD_W, 12);
  for (let x = -6; x < WORLD_W; x += 9 + Math.floor(rnd() * 6)) {
    const r = 5 + Math.floor(rnd() * 4), cy = 5 + Math.floor(rnd() * 4);
    ctx.fillStyle = rnd() < 0.5 ? '#264F22' : '#3A6E31';
    ctx.fillRect(x, cy - r, r * 2, r * 2);
    ctx.fillStyle = 'rgba(160,210,120,0.25)';
    ctx.fillRect(x + 2, cy - r + 1, r, 2);
  }
  // talud de hierba hasta la barandilla
  ctx.fillStyle = COLORS.grassOut;
  ctx.fillRect(0, 12, WORLD_W, standBot - 12 + 9);
  for (let i = 0; i < WORLD_W * 3; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(20,60,20,0.3)' : 'rgba(140,200,110,0.2)';
    ctx.fillRect(Math.floor(rnd() * WORLD_W), 12 + Math.floor(rnd() * (standBot - 3)), 1, 1);
  }
  // grada de hormigón
  const sx0 = Math.round(wx(CEF_STAND.x0, 0)), sx1 = Math.round(wx(CEF_STAND.x1, 0));
  ctx.fillStyle = '#111';
  ctx.fillRect(sx0 - 3, 2, sx1 - sx0 + 6, standBot - 1);
  ctx.fillStyle = '#8E9097';
  ctx.fillRect(sx0 - 2, 3, sx1 - sx0 + 4, standBot - 3);
  for (const by of CEF_ROWS) {
    ctx.fillStyle = '#B4B6BC'; // huella del escalón
    ctx.fillRect(sx0 - 2, by - 2, sx1 - sx0 + 4, 3);
    ctx.fillStyle = '#6C6E75'; // tabica
    ctx.fillRect(sx0 - 2, by + 1, sx1 - sx0 + 4, 1);
  }
  // pequeñas escaleras laterales
  ctx.fillStyle = '#A2A4AA';
  for (const ex of [sx0 - 9, sx1 + 3]) {
    for (let i = 0; i < 4; i++) ctx.fillRect(ex, 8 + i * 7, 6, 3);
  }
  // barandilla verde a lo largo de la banda
  const ry = standBot + 2;
  ctx.fillStyle = '#1F4D2C';
  ctx.fillRect(0, ry, WORLD_W, 1);
  ctx.fillRect(0, ry + 4, WORLD_W, 1);
  for (let x = 0; x < WORLD_W; x += 12) ctx.fillRect(x, ry, 1, 7);
  // pancartas colgadas solo delante de la grada
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  let bx = sx0, bi = 0;
  while (bx < sx1 - 20) {
    const text = theme.boards[bi % theme.boards.length];
    const w = Math.ceil(ctx.measureText(text).width) + 10;
    if (bx + w > sx1) break;
    const pink = bi % 2 === 0;
    ctx.fillStyle = '#111';
    ctx.fillRect(bx - 1, ry, w, 9);
    ctx.fillStyle = pink ? COLORS.pink : '#FFFFFF';
    ctx.fillRect(bx, ry + 1, w - 2, 7);
    ctx.fillStyle = pink ? '#FFFFFF' : COLORS.green;
    ctx.fillText(text, bx + 4, ry + 1);
    bx += w + 6;
    bi++;
  }
}

/** Afición de la grada del Ceferino: figuras de cuerpo entero, nunca más de 100. Coordenadas en px de mundo. */
export function ceferinoFans(theme: StadiumTheme, seed: number, count = 80): Fan[] {
  const rnd = mulberry32(seed);
  const sx0 = Math.round(wx(CEF_STAND.x0, 0)) + 4, sx1 = Math.round(wx(CEF_STAND.x1, 0)) - 4;
  const slots: { x: number; y: number }[] = [];
  CEF_ROWS.forEach((by, r) => {
    for (let x = sx0 + (r % 2) * 4; x <= sx1; x += CEF_COL) slots.push({ x, y: by });
  });
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  const SK = ['#F1C9A5', '#EDBE9C', '#C68C63', '#8D5A3B', '#F5D7BC'];
  const HC = ['#1A1A1A', '#2A1A10', '#5A3A1E', '#7A7A7A', '#C9A15A', '#B5651D'];
  const n = Math.min(100, count, slots.length);
  const fans: Fan[] = [];
  for (let i = 0; i < n; i++) {
    const away = rnd() < 0.12;
    const pal = away ? theme.awayCrowdColors : theme.crowdColors;
    const r = rnd();
    fans.push({
      x: slots[i].x, y: slots[i].y,
      skin: SK[Math.floor(rnd() * SK.length)], shirt: pal[Math.floor(rnd() * pal.length)], hair: HC[Math.floor(rnd() * HC.length)],
      pose: r < 0.45 ? 'cheer' : r < 0.75 ? 'talk' : 'drink', face: rnd() < 0.5 ? 1 : -1, ph: rnd() * 6.28,
    });
  }
  return fans.sort((a, b) => a.y - b.y);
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
export interface Fan { x: number; y: number; skin: string; shirt: string; hair: string; pose: 'grill' | 'drink' | 'talk' | 'serve' | 'cheer'; face: 1 | -1; ph: number }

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
  } else if (f.pose === 'cheer') {
    // anima: brazos arriba a ratos (los dos)
    const up = Math.sin(t * 2.2 + f.ph) > 0.2;
    const bx = f.face > 0 ? sx - 3 : sx + 3;
    ctx.fillRect(ax, y0 + (up ? 1 : 5), 1, up ? 3 : 2);
    ctx.fillRect(bx, y0 + (up ? 1 : 5), 1, up ? 3 : 2);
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
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  const label = '3er T';
  ctx.fillStyle = COLORS.pink;
  ctx.fillRect(sx + 8, sy - 20, Math.ceil(ctx.measureText(label).width) + 3, 7);
  ctx.fillStyle = '#FFF';
  ctx.fillText(label, sx + 10, sy - 21);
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
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.pink;
  ctx.fillText(title, Math.round(x - Math.round(ctx.measureText(title).width) / 2), y);
  ctx.fillStyle = '#FFD54F';
  ctx.fillText(line, Math.round(x - Math.round(ctx.measureText(line).width) / 2), y + 10);
  ctx.fillStyle = '#333';
  ctx.fillRect(x - 2, y + 21, 4, 6);
}

export { PX_X, SKEW };
