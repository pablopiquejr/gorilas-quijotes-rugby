import type { Match, Mode } from '../Match';
import { COLORS, CROSSBAR, FONT, G, HUD_H, POST_HALF, POST_H, VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { dotted, rugbyBall, text, textOutline } from '../render/draw';
import { FRAME } from '../render/sprites';
import { displayName } from '../../data/positions';

/** Horizonte bajo, para que la H quepa entera entre el césped y el marcador. */
const HORIZON = 98;
/** Focal fija: los palos se ven a su distancia y con su anchura en todas las patadas. */
const F = 210;
const CAM_BACK = 4.5;
const CAM_H = 1.7;

/** CONVERSION / golpe a palos: vista tras el pateador, deslizar hacia arriba para chutar. */
export class GoalKick implements Mode {
  name = 'CONVERSION';
  clockRunning = false;
  showField = false;
  m: Match;
  type: 'conversion' | 'penalty';
  dist: number; // metros desde el punto de patada hasta la línea de palos
  offset: number; // posición lateral de los palos respecto al pateador (m, + derecha)
  wind: number; // m/s lateral
  state: 'aim' | 'flight' | 'result' = 'aim';
  start: { x: number; y: number; t: number } | null = null;
  cur: { x: number; y: number } | null = null;
  ball = { d: 0, l: 0, h: 0 };
  vel = { d: 0, l: 0, h: 0 };
  t = 0;
  success = false;
  resultT = 0;
  spot: { x: number; y: number };
  /** La cámara solo sube si el balón se va por encima del marcador (la H se ve entera desde el principio). */
  camY = 0;
  /** Altura de los palos (m): los de siempre de lejos; de cerca, más bajos, para que se vean hasta la punta. */
  postsTop: number;
  /** Estela del balón en vuelo. */
  trail: { d: number; l: number; h: number }[] = [];
  trailT = 0;
  /** Dónde cruzó (o cayó) el balón: se marca en verde si entra y en rojo si no. */
  cross: { d: number; l: number; h: number; ok: boolean; short: boolean } | null = null;

  constructor(m: Match, x: number, y: number, type: 'conversion' | 'penalty') {
    this.m = m;
    this.type = type;
    this.spot = { x, y };
    if (type === 'conversion') {
      this.offset = 35 - clamp(y, 2, 68);
      this.dist = 12 + Math.abs(this.offset) * 0.35;
    } else {
      this.offset = 35 - clamp(y, 2, 68);
      // pegado a la línea y escorado, el pateador se echa atrás para tener ángulo (la marca lo permite)
      this.dist = Math.max(8, 100 - x, Math.abs(this.offset) * 0.42);
    }
    this.wind = m.rng.range(-3.5, 3.5);
    this.ball = { d: 0, l: 0, h: 0.15 };
    // la punta de los palos queda al menos 8 px por debajo del marcador
    this.postsTop = Math.min(POST_H, CAM_H + ((HORIZON - HUD_H - 8) * (this.dist + CAM_BACK)) / F);
  }

  get kicker() { return this.m.kicker; }
  hudRight() { return this.type === 'conversion' ? 'TRANSFORMACIÓN' : `GOLPE A PALOS ${Math.round(this.dist)}M`; }

  update(dt: number) {
    this.t += dt;
    if (this.state === 'flight') {
      const fdt = dt * 0.8; // vuelo algo más lento, para seguir el balón con la vista
      this.vel.h -= G * fdt;
      this.vel.l += this.wind * 0.35 * fdt * (1 - this.kicker.attr.kicking / 16);
      const pd = this.ball.d, pl = this.ball.l, ph = this.ball.h;
      this.ball.d += this.vel.d * fdt;
      this.ball.l += this.vel.l * fdt;
      this.ball.h += this.vel.h * fdt;
      this.trailT -= dt;
      if (this.trailT <= 0) {
        this.trailT = 0.03;
        this.trail.push({ ...this.ball });
        if (this.trail.length > 45) this.trail.shift();
      }
      if (pd < this.dist && this.ball.d >= this.dist) {
        // punto exacto en el que cruza la línea de palos
        const k = (this.dist - pd) / Math.max(1e-6, this.ball.d - pd);
        const cl = pl + (this.ball.l - pl) * k, ch = ph + (this.ball.h - ph) * k;
        const inside = Math.abs(cl - this.offset) < POST_HALF - 0.1;
        this.success = inside && ch > CROSSBAR;
        this.cross = { d: this.dist, l: cl, h: ch, ok: this.success, short: false };
      }
      if (this.ball.h <= 0 || this.ball.d > this.dist + 15) {
        if (this.ball.d < this.dist) {
          this.success = false;
          this.cross = { d: this.ball.d, l: this.ball.l, h: 0, ok: false, short: true };
        }
        this.state = 'result';
        this.resultT = 0;
        this.announce();
      }
    } else if (this.state === 'result') {
      this.resultT += dt;
    }
    // la cámara solo sube si el balón se va por encima del marcador (o cruzó por encima de lo visible)
    let want = 0;
    if (this.state === 'flight') want = HUD_H + 10 - this.rawY(this.ball.d, this.ball.h);
    else if (this.state === 'result' && this.cross) want = HUD_H + 16 - this.rawY(this.cross.d, this.cross.h);
    this.camY += (clamp(want, 0, 160) - this.camY) * Math.min(1, dt * 5);
  }

  /** Altura en pantalla sin el movimiento de cámara. */
  private rawY(d: number, h: number) { return HORIZON + (CAM_H - h) * (F / Math.max(0.5, d + CAM_BACK)); }

  private announce() {
    const m = this.m;
    const pts = this.type === 'conversion' ? 2 : 3;
    if (this.success) {
      m.addScore(0, pts, this.type === 'conversion' ? 'conv' : 'pen');
      sfx.cheer(); sfx.good();
      m.flash = 0.25;
    } else { sfx.groan(); m.say('Eso entraba hasta con la zurda...'); }
    const title = this.success ? (this.type === 'conversion' ? '¡TRANSFORMADO!' : '¡GOLPE DENTRO!') : '¡FALLADO!';
    m.banner(title, `${m.cfg.userTeam.teamId} ${m.score[0]} - ${m.score[1]} ${m.cfg.oppTeam.teamId}`, 1.8, this.success ? '#7CFC6A' : '#FF7043', () => {
      if (this.type === 'penalty' && !this.success) m.dropOut(1);
      else m.restart(1);
    });
  }

  /** Hacia dónde va (y con qué velocidad) un deslizamiento: la dirección es justo la de la línea que se ve al apuntar,
   *  que llega a la línea de palos en el punto marcado. noise: el pie del pateador (según su PAT). */
  private launch(dx: number, dy: number, dtMs: number, noise: boolean) {
    const k = this.kicker.attr.kicking;
    const len = Math.hypot(dx, dy);
    const power = clamp((len / 150) * (0.85 + clamp(220 / Math.max(80, dtMs), 0, 1.2) * 0.25), 0.15, 1.25);
    const maxRange = 30 + k * 4.5;
    const range = power * maxRange;
    const angle = (35 * Math.PI) / 180;
    const v = Math.sqrt((range * G) / Math.sin(2 * angle));
    const aim = Math.atan2(this.aimL(dx, dy), this.dist) + (noise ? this.m.rng.normal(0, Math.max(0.004, 0.01 + (11 - k) * 0.005)) : 0);
    return { d: v * Math.cos(angle) * Math.cos(aim), l: v * Math.cos(angle) * Math.sin(aim), h: v * Math.sin(angle) };
  }

  /** Punto lateral (m) de la línea de palos al que apunta el deslizamiento: donde la recta del dedo, trazada desde el
   *  tee, corta la base de los palos en pantalla. */
  private aimL(dx: number, dy: number) {
    const ang = clamp(Math.atan2(dx, -dy), -1.35, 1.35);
    const tee = this.proj(0, 0, 0), base = this.proj(this.dist, 0, 0);
    const x = tee.x + Math.tan(ang) * (tee.y - base.y);
    return (x - (VIEW_W / 2 - this.pan)) / base.s;
  }

  /** Vuelo previsto sin viento ni fallo del pie: hasta la línea de palos o hasta que cae. */
  private predict(dx: number, dy: number, dtMs: number) {
    const v = this.launch(dx, dy, dtMs, false);
    const b = { d: 0, l: 0, h: 0.15 };
    const pts: { d: number; l: number; h: number }[] = [];
    for (let i = 0; i < 400; i++) {
      const st = 0.02;
      v.h -= G * st;
      const pd = b.d, pl = b.l, ph = b.h;
      b.d += v.d * st; b.l += v.l * st; b.h += v.h * st;
      if (b.d >= this.dist) {
        const k = (this.dist - pd) / Math.max(1e-6, b.d - pd);
        pts.push({ d: this.dist, l: pl + (b.l - pl) * k, h: ph + (b.h - ph) * k });
        break;
      }
      if (b.h <= 0) { pts.push({ d: b.d, l: b.l, h: 0 }); break; }
      pts.push({ ...b });
    }
    return pts;
  }

  private kick(dx: number, dy: number, dtMs: number) {
    this.vel = this.launch(dx, dy, dtMs, true);
    this.ball = { d: 0, l: 0, h: 0.15 };
    this.state = 'flight';
    this.t = 0;
    sfx.kick();
  }

  /** Ángulo en pantalla desde el tee hasta la base de los palos. */
  private postsAngle() {
    const sp = this.proj(this.dist, this.offset, 0), tp = this.proj(0, 0, 0);
    return Math.atan2(sp.x - tp.x, tp.y - sp.y);
  }

  // ---------------- proyección
  /** Encuadre: en las patadas desde la banda, la vista se corre lo justo para que quepa la H entera (+ = palos a la derecha). */
  private get pan() {
    const right = this.offset > 0;
    const edge = (Math.abs(this.offset) + POST_HALF) * (F / (this.dist + CAM_BACK)) + (right ? 16 : 42);
    return Math.max(0, Math.round(edge - VIEW_W / 2)) * (right ? 1 : -1);
  }
  private proj(d: number, l: number, h: number) {
    const z = d + CAM_BACK;
    const s = F / Math.max(0.5, z);
    return { x: VIEW_W / 2 - this.pan + l * s, y: HORIZON + Math.round(this.camY) + (CAM_H - h) * s, s };
  }

  renderScene(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const hz = HORIZON + Math.round(this.camY);
    // Cielo (más cielo cuanto más sube la cámara)
    ctx.fillStyle = '#5EA8E8';
    ctx.fillRect(0, HUD_H, VIEW_W, Math.max(0, hz - 72 - HUD_H));
    const sky = ['#5EA8E8', '#6EB4EC', '#80C0EF', '#93CBF2', '#A7D6F5'];
    sky.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, hz - 72 + i * 10, VIEW_W, 10); });
    // Grada al fondo
    ctx.fillStyle = '#3B3F4A';
    ctx.fillRect(0, hz - 22, VIEW_W, 22);
    for (let x = 0; x < VIEW_W; x += 3) for (let r = 0; r < 4; r++) {
      const cols = m.theme.crowdColors;
      ctx.fillStyle = cols[(x * 7 + r * 13) % cols.length];
      ctx.fillRect(x, hz - 20 + r * 5 + (this.success && this.state === 'result' && (x + r) % 2 ? -1 : 0), 2, 2);
    }
    ctx.fillStyle = COLORS.pink;
    ctx.fillRect(0, hz - 4, VIEW_W, 4);
    // Césped en perspectiva por franjas
    for (let y = hz; y < 270; y++) {
      const z = (F * CAM_H) / Math.max(0.01, y - hz + 0.5) - CAM_BACK;
      const band = Math.floor((z + 1000) / 5) % 2;
      ctx.fillStyle = band ? COLORS.grassDark : COLORS.grassLight;
      ctx.fillRect(0, y, VIEW_W, 1);
    }
    // Línea de ensayo / marca de palos
    ctx.fillStyle = '#F4F4F4';
    ctx.fillRect(0, Math.round(this.proj(this.dist, 0, 0).y), VIEW_W, 1);
    // Postes
    const pl = this.proj(this.dist, this.offset - POST_HALF, 0);
    const pr = this.proj(this.dist, this.offset + POST_HALF, 0);
    const bar = this.proj(this.dist, this.offset, CROSSBAR);
    const top = this.proj(this.dist, this.offset, this.postsTop);
    const w = Math.max(1, Math.round(pl.s * 0.15));
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(Math.round(pl.x), Math.round(top.y), w, Math.round(pl.y - top.y));
    ctx.fillRect(Math.round(pr.x), Math.round(top.y), w, Math.round(pr.y - top.y));
    ctx.fillRect(Math.round(pl.x), Math.round(bar.y), Math.round(pr.x - pl.x) + w, w);
    ctx.fillStyle = m.theme.padColor;
    const padH = Math.round(pl.s * 1.5);
    ctx.fillRect(Math.round(pl.x) - 1, Math.round(pl.y) - padH, w + 2, padH);
    ctx.fillRect(Math.round(pr.x) - 1, Math.round(pr.y) - padH, w + 2, padH);

    // Pateador de espaldas + tee
    const kk = this.kicker;
    const img = kk.sprite.right[this.state === 'aim' ? FRAME.BACK : FRAME.RUN1];
    const sc = 4;
    const tee = this.proj(0, 0, 0);
    const kx = tee.x - 26 - (this.state !== 'aim' ? 8 : 0), ky = 262 + Math.round(this.camY);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, Math.round(kx - (kk.sprite.w * sc) / 2), Math.round(ky - kk.sprite.h * sc), kk.sprite.w * sc, kk.sprite.h * sc);
    const teeColor = kk.p.appearance.teeColor || '#FFB300';
    // tee: base, columna y copa
    const tx = Math.round(tee.x), ty = Math.round(tee.y);
    ctx.fillStyle = '#111';
    ctx.fillRect(tx - 6, ty - 3, 12, 4);
    ctx.fillRect(tx - 3, ty - 8, 6, 6);
    ctx.fillRect(tx - 5, ty - 10, 10, 3);
    ctx.fillStyle = teeColor;
    ctx.fillRect(tx - 5, ty - 2, 10, 2);
    ctx.fillRect(tx - 2, ty - 7, 4, 5);
    ctx.fillRect(tx - 4, ty - 9, 8, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(tx - 4, ty - 2, 3, 1);

    // Balón
    const bp = this.proj(this.ball.d, this.ball.l, this.ball.h);
    const gs = this.proj(this.ball.d, this.ball.l, 0);
    const r = Math.max(2.4, bp.s * 0.2);
    const onTee = this.state === 'aim' || (this.ball.d < 0.3 && this.ball.h < 0.4);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(Math.round(gs.x - r), Math.round(gs.y), Math.round(r * 2), Math.max(1, Math.round(r / 2)));
    // estela del vuelo
    this.trail.forEach((p, i) => {
      const q = this.proj(p.d, p.l, p.h);
      const a = (i + 1) / this.trail.length;
      ctx.fillStyle = `rgba(255,213,79,${(0.2 + a * 0.65).toFixed(2)})`;
      ctx.fillRect(Math.round(q.x) - 1, Math.round(q.y - Math.max(2.4, q.s * 0.2)) - 1, 2, 2);
    });
    if (onTee) {
      // de pie sobre el tee, ligeramente inclinado hacia los palos
      const rl = Math.max(4, r * 1.55), rs = Math.max(3, r);
      rugbyBall(ctx, tx, ty - 9 - rl + 1, rl, rs, 0.12);
    } else {
      // en vuelo: gira sobre sí mismo
      rugbyBall(ctx, bp.x, bp.y - r, Math.max(3.6, r * 1.5), Math.max(2.4, r), this.t * 9);
    }
    // por dónde ha pasado: verde dentro, rojo fuera
    if (this.cross) {
      const c = this.cross;
      const q = this.proj(c.d, c.l, c.h);
      const qx = Math.round(q.x), qy = Math.round(q.y);
      const col = c.ok ? '#7CFC6A' : '#FF5252';
      ctx.lineWidth = 3; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.arc(qx + 0.5, qy + 0.5, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = col;
      ctx.beginPath(); ctx.arc(qx + 0.5, qy + 0.5, 6, 0, Math.PI * 2); ctx.stroke();
      const inside = Math.abs(c.l - this.offset) < POST_HALF - 0.1;
      const why = c.ok ? 'DENTRO' : c.short ? 'CORTA' : !inside ? (c.l < this.offset ? 'FUERA POR LA IZDA.' : 'FUERA POR LA DCHA.') : 'BAJA';
      textOutline(ctx, why, clamp(qx, 60, VIEW_W - 60), Math.max(HUD_H + 3, qy - 18), col, '#000', 'center', false);
    }

    // Viento: flecha con punta hacia donde sopla y su fuerza. Al lado del botón de pausa, o a la derecha si los palos caen ahí
    const wkmh = Math.round(Math.abs(this.wind) * 3.6);
    const dir = this.wind > 0.15 ? 1 : this.wind < -0.15 ? -1 : 0;
    ctx.fillStyle = 'rgba(5,5,5,0.7)';
    ctx.font = FONT;
    const label = dir ? `VIENTO ${wkmh} KM/H ${dir > 0 ? 'DCHA.' : 'IZDA.'}` : 'SIN VIENTO';
    const bw = Math.max(92, Math.ceil(ctx.measureText(label).width) + 10);
    const wx = pl.x - 8 < 36 + bw ? VIEW_W - 6 - bw : 36;
    ctx.fillRect(wx, HUD_H + 3, bw, 28);
    text(ctx, label, wx + 5, HUD_H + 6, '#FFFFFF');
    if (dir) {
      const cx = wx + Math.round(bw / 2), ay = HUD_H + 22;
      const len = Math.max(10, Math.round(Math.abs(this.wind) * 8)); // largo según la fuerza
      const x0 = Math.round(cx - (dir * len) / 2), x1 = Math.round(cx + (dir * len) / 2);
      ctx.fillStyle = '#7FD8FF';
      ctx.fillRect(Math.min(x0, x1), ay - 1, Math.abs(x1 - x0), 3);
      // punta de flecha (triángulo)
      for (let i = 0; i <= 4; i++) ctx.fillRect(x1 + dir * i, ay - 4 + i, 1, 9 - i * 2);
    }
    // los textos van en el césped, al lado libre del pateador: ni la H ni el balón quedan tapados
    const free = tee.x > VIEW_W / 2 + 24 ? { x0: 8, x1: tee.x - 52, al: 'left' as const, tx: 8 } : { x0: tee.x + 20, x1: VIEW_W - 8, al: 'right' as const, tx: VIEW_W - 8 };
    text(ctx, `${displayName(kk.p)} · PAT ${kk.attr.kicking}`, free.tx, 212, '#FFD54F', free.al);
    text(ctx, `${Math.round(this.dist)}M · ${this.offset > 0 ? 'PALOS A LA DCHA.' : this.offset < 0 ? 'PALOS A LA IZDA.' : 'CENTRADO'}`, free.tx, 223, '#FFFFFF', free.al);

    if (this.state === 'aim') {
      if (this.start && this.cur) {
        dotted(ctx, this.start.x, this.start.y, this.cur.x, this.cur.y, '#FFD54F', 3);
        const dx = this.cur.x - this.start.x, dy = this.cur.y - this.start.y;
        if (dy < -6) {
          // dirección: la recta desde el tee hasta el punto de la línea de palos al que se apunta
          const l = this.aimL(dx, dy);
          const g = this.proj(this.dist, l, 0);
          dotted(ctx, tee.x, tee.y, g.x, g.y, 'rgba(255,255,255,0.6)', 5);
          // vuelo previsto (sin viento): llega o se queda corta, y por dónde cruza la línea de palos
          const pts = this.predict(dx, dy, performance.now() - this.start.t);
          ctx.fillStyle = 'rgba(255,213,79,0.85)';
          pts.forEach((p, i) => { if (i % 3 === 0) { const q = this.proj(p.d, p.l, p.h); ctx.fillRect(Math.round(q.x) - 1, Math.round(q.y) - 1, 2, 2); } });
          const end = pts[pts.length - 1];
          if (end) {
            const q = this.proj(end.d, end.l, end.h);
            const reach = end.d >= this.dist - 0.01;
            const ok = reach && Math.abs(end.l - this.offset) < POST_HALF - 0.1 && end.h > CROSSBAR;
            const col = ok ? '#7CFC6A' : '#FF5252';
            const qx = Math.round(q.x), qy = Math.round(q.y);
            ctx.fillStyle = '#000';
            ctx.fillRect(qx - 5, qy - 1, 11, 3); ctx.fillRect(qx - 1, qy - 5, 3, 11);
            ctx.fillStyle = col;
            ctx.fillRect(qx - 4, qy, 9, 1); ctx.fillRect(qx, qy - 4, 1, 9);
            if (!reach) textOutline(ctx, 'CORTA', clamp(qx, 30, VIEW_W - 30), qy - 14, col, '#000', 'center', false);
          }
        }
      } else {
        const bob = Math.round(Math.sin(this.t * 5) * 3);
        const cx = free.al === 'right' ? Math.min((free.x0 + free.x1) / 2, free.x0 + 90) : Math.max((free.x0 + free.x1) / 2, free.x1 - 90);
        textOutline(ctx, 'DESLIZA', cx, 142 + bob, '#FFFFFF');
        textOutline(ctx, 'HACIA ARRIBA', cx, 158 + bob, '#FFFFFF');
        if (this.m.cfg.settings.showHints) {
          text(ctx, 'EL ÁNGULO DA LA DIRECCIÓN', cx, 182, '#FFD54F', 'center');
          text(ctx, 'LARGO Y RÁPIDO, MÁS POTENCIA', cx, 192, '#FFD54F', 'center');
        }
      }
    }
  }

  pointerDown(x: number, y: number) {
    if (this.state !== 'aim') return;
    this.start = { x, y, t: performance.now() };
    this.cur = { x, y };
  }
  pointerMove(x: number, y: number) { if (this.start) this.cur = { x, y }; }
  pointerUp(x: number, y: number) {
    if (!this.start || this.state !== 'aim') return;
    const dx = x - this.start.x, dy = y - this.start.y;
    const dt = performance.now() - this.start.t;
    this.start = null; this.cur = null;
    if (dy > -18) return;
    this.kick(dx, dy, dt);
  }
  key(code: string, down: boolean) {
    if (!down || this.state !== 'aim') return;
    if (code === 'Space' || code === 'Enter') {
      // Teclado: apunta automáticamente a palos con potencia estimada
      const need = (Math.hypot(this.dist, this.offset) + 6) / (30 + this.kicker.attr.kicking * 4.5);
      const L = clamp(need, 0.3, 1.2) * 150;
      const a = this.postsAngle();
      this.kick(Math.sin(a) * L, -Math.cos(a) * L, 220);
    }
  }
}
