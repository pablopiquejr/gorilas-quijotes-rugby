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

/** Postes en H con perspectiva isométrica. xLine = 0 ó 100. */
export function drawPosts(ctx: CanvasRenderingContext2D, xLine: number, camX: number, camY: number, padColor: string) {
  const yFar = 35 - POST_HALF, yNear = 35 + POST_HALF;
  // Ligero desplazamiento visual para que la H se lea aunque las líneas sean verticales
  const fx = Math.round(wx(xLine, yFar) - camX + 7), fy = Math.round(wy(yFar) - camY);
  const nx = Math.round(wx(xLine, yNear) - camX - 7), ny = Math.round(wy(yNear) - camY);
  const h = Math.round(POST_H * PX_Z), bar = Math.round(CROSSBAR * PX_Z);
  // sombras
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(fx + 2, fy, 10, 1);
  ctx.fillRect(nx + 2, ny, 10, 1);
  // poste lejano
  ctx.fillStyle = '#DADADA';
  ctx.fillRect(fx, fy - h, 2, h);
  // travesaño
  ctx.strokeStyle = '#F2F2F2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(fx + 1, fy - bar);
  ctx.lineTo(nx + 1, ny - bar);
  ctx.stroke();
  // poste cercano
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(nx, ny - h, 2, h);
  // protecciones
  ctx.fillStyle = padColor;
  ctx.fillRect(fx - 1, fy - 5, 4, 5);
  ctx.fillRect(nx - 1, ny - 5, 4, 5);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(fx - 1, fy - 3, 4, 1);
  ctx.fillRect(nx - 1, ny - 3, 4, 1);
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
