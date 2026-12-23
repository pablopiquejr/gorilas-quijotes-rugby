import { FONT, FONT_BIG, VIEW_W } from '../constants';

/** Alinea a mano y redondea el inicio del texto a píxel entero (centrar un ancho impar dejaba medio píxel y la letra se emborronaba). */
function snapX(ctx: CanvasRenderingContext2D, s: string, x: number, align: CanvasTextAlign): number {
  if (align === 'left' || align === 'start') return Math.round(x);
  const w = Math.round(ctx.measureText(s).width);
  return align === 'right' || align === 'end' ? Math.round(x) - w : Math.round(x - w / 2);
}

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color = '#FFF', align: CanvasTextAlign = 'left', big = false, shadow = true) {
  ctx.font = big ? FONT_BIG : FONT;
  x = snapX(ctx, s, x, align); y = Math.round(y);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  if (shadow) {
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillText(s, x + 1, y + 1);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.textAlign = 'left';
}

export function textOutline(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, outline = '#000', align: CanvasTextAlign = 'center', big = true) {
  ctx.font = big ? FONT_BIG : FONT;
  x = snapX(ctx, s, x, align); y = Math.round(y);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = outline;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1], [2, 2]]) ctx.fillText(s, x + dx, y + dy);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.textAlign = 'left';
}

export function measure(ctx: CanvasRenderingContext2D, s: string, big = false) {
  ctx.font = big ? FONT_BIG : FONT;
  return ctx.measureText(s).width;
}

export interface Button { id: string; x: number; y: number; w: number; h: number; label: string; color?: string; disabled?: boolean; /** Texto oscuro (botón claro). */ ink?: string }

export function drawButton(ctx: CanvasRenderingContext2D, b: Button, pressed = false) {
  const c = b.disabled ? '#555' : b.color || '#FF4FA3';
  ctx.fillStyle = '#000';
  ctx.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 3);
  ctx.fillStyle = c;
  ctx.fillRect(b.x, b.y + (pressed ? 1 : 0), b.w, b.h);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(b.x, b.y + (pressed ? 1 : 0), b.w, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  if (!pressed) ctx.fillRect(b.x, b.y + b.h, b.w, 1);
  text(ctx, b.label, b.x + b.w / 2, b.y + (b.h - 8) / 2 + (pressed ? 1 : 0), b.disabled ? '#999' : b.ink ?? '#FFF', 'center');
}

export function hit(b: Button, x: number, y: number, pad = 4) {
  return !b.disabled && x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
}

export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, border = '#FF4FA3', fill = 'rgba(5,5,5,0.88)') {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = border;
  ctx.fillRect(x, y, w, 1); ctx.fillRect(x, y + h - 1, w, 1); ctx.fillRect(x, y, 1, h); ctx.fillRect(x + w - 1, y, 1, h);
}

export function dotted(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, step = 4, phase = 0) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.floor(d / step);
  ctx.fillStyle = color;
  for (let i = 0; i <= n; i++) {
    if ((i + Math.floor(phase)) % 2) continue;
    const t = n ? i / n : 0;
    ctx.fillRect(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), 1, 1);
  }
}

/**
 * Flecha pequeña a trazos con punta: el recorrido de un jugador en una jugada (px de pantalla).
 * Con tres puntos hace curva (el del medio tira de ella). phase: los trazos avanzan hacia la punta.
 */
export function arrow(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], color: string, phase = 0) {
  if (pts.length < 2) return;
  const a = pts[0], z = pts[pts.length - 1], c = pts.length > 2 ? pts[1] : { x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 };
  const at = (t: number) => ({
    x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * z.x,
    y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * z.y,
  });
  let len = 0, p = a;
  const N = 24;
  const line: { x: number; y: number; d: number }[] = [{ ...a, d: 0 }];
  for (let i = 1; i <= N; i++) { const q = at(i / N); len += Math.hypot(q.x - p.x, q.y - p.y); line.push({ ...q, d: len }); p = q; }
  if (len < 7) return;
  const spot = (d: number) => {
    let i = 1;
    while (i < N && line[i].d < d) i++;
    const u = line[i - 1], w = line[i], k = w.d > u.d ? (d - u.d) / (w.d - u.d) : 0;
    return { x: u.x + (w.x - u.x) * k, y: u.y + (w.y - u.y) * k };
  };
  // punta: triángulo de 5 px orientado con el final del recorrido
  const tail = spot(Math.max(0, len - 5));
  const l = Math.hypot(z.x - tail.x, z.y - tail.y) || 1;
  const ux = (z.x - tail.x) / l, uy = (z.y - tail.y) / l;
  const px: [number, number][] = [];
  for (let d = 4 + (Math.floor(phase) % 5); d < len - 4; d += 5) for (const o of [0, 1, 2]) { if (d + o < len - 4) { const q = spot(d + o); px.push([Math.round(q.x), Math.round(q.y)]); } }
  for (let k = 0; k <= 4; k++) for (let j = -k * 0.75; j <= k * 0.75 + 0.01; j += 0.75) px.push([Math.round(z.x - ux * k - uy * j), Math.round(z.y - uy * k + ux * j)]);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  for (const [x, y] of px) ctx.fillRect(x, y + 1, 1, 1);
  ctx.fillStyle = color;
  for (const [x, y] of px) ctx.fillRect(x, y, 1, 1);
}

/**
 * Zonas que los bocadillos no deben tapar: los paneles de abajo en el centro (ruck, maul, melé, touch, golpe y el nombre
 * del portador), el joystick y los botones de pase y patada, pegados al borde derecho (la vista se ensancha en los móviles
 * alargados: con una zona fija, los bocadillos tapaban los botones).
 */
export function controlZones() {
  return [
    { x: Math.round(VIEW_W / 2 - 112), y: 192, w: 224, h: 78 },
    { x: 0, y: 160, w: 112, h: 110 },
    { x: VIEW_W - 134, y: 180, w: 134, h: 90 },
  ];
}

/** Bocadillo con el pico en (x, y). `align`: hacia dónde crece respecto al pico (centrado, a la derecha o a la izquierda). */
export function bubble(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, maxW = 140, avoid: { x: number; y: number; w: number; h: number }[] = controlZones(), align: 'center' | 'left' | 'right' = 'center') {
  ctx.font = FONT;
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width))) + 8;
  const h = lines.length * 9 + 4;
  let bx = Math.round(align === 'left' ? x - 8 : align === 'right' ? x + 8 - w : x - w / 2), by = Math.round(y - h - 5);
  bx = Math.max(2, Math.min(VIEW_W - w - 2, bx));
  // si tapa los mandos o un panel, sube por encima (dos vueltas: al subir puede caer encima de otra zona)
  for (let pass = 0; pass < 2; pass++) for (const z of avoid) {
    if (bx < z.x + z.w && bx + w > z.x && by < z.y + z.h && by + h + 3 > z.y) by = z.y - h - 6;
  }
  by = Math.max(20, by);
  ctx.fillStyle = '#000';
  ctx.fillRect(bx - 1, by - 1, w + 2, h + 2);
  ctx.fillStyle = '#FFFDE7';
  ctx.fillRect(bx, by, w, h);
  const tx = Math.max(bx + 3, Math.min(bx + w - 6, Math.round(x)));
  ctx.fillStyle = '#000';
  ctx.fillRect(tx - 1, by + h, 4, 2);
  ctx.fillStyle = '#FFFDE7';
  ctx.fillRect(tx, by + h, 2, 1);
  ctx.fillRect(tx, by + h + 1, 1, 2);
  lines.forEach((l, i) => text(ctx, l, bx + 4, by + 2 + i * 9, '#222', 'left', false, false));
}

export function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, v: number, color: string, bg = '#222') {
  ctx.fillStyle = '#000';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.round(w * Math.max(0, Math.min(1, v))), h);
}

export function ellipse(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  cx = Math.round(cx); cy = Math.round(cy);
  for (let dy = -ry; dy <= ry; dy++) {
    const w = Math.round(rx * Math.sqrt(1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5))));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}

/**
 * Balón de rugby ovalado en pixel art.
 * rLong: semieje largo, rShort: semieje corto, ang: giro del eje largo (0 = vertical, de pie).
 */
export function rugbyBall(ctx: CanvasRenderingContext2D, cx: number, cy: number, rLong: number, rShort: number, ang: number) {
  const c = Math.cos(ang), sn = Math.sin(ang);
  const R = Math.ceil(rLong) + 1;
  const inside = (x: number, y: number, grow: number) => {
    const u = x * c + y * sn; // a lo ancho
    const v = -x * sn + y * c; // a lo largo
    return (u * u) / ((rShort + grow) * (rShort + grow)) + (v * v) / ((rLong + grow) * (rLong + grow)) <= 1;
  };
  cx = Math.round(cx); cy = Math.round(cy);
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      const px = x + 0.5, py = y + 0.5;
      if (inside(px, py, 0)) {
        const u = px * c + py * sn, v = -px * sn + py * c;
        // luz a un lado, sombra al otro, costuras en las puntas
        let col = u < -rShort * 0.35 ? '#E0904A' : u > rShort * 0.45 ? '#9A4E1E' : '#C46A2B';
        if (Math.abs(v) > rLong * 0.62 && Math.abs(u) < 0.8) col = '#F2E6D8';
        if (Math.abs(u) < 0.6 && Math.abs(v) < rLong * 0.38) col = '#F2E6D8'; // cordones
        ctx.fillStyle = col;
        ctx.fillRect(cx + x, cy + y, 1, 1);
      } else if (inside(px, py, 1)) {
        ctx.fillStyle = '#111';
        ctx.fillRect(cx + x, cy + y, 1, 1);
      }
    }
  }
}
