import type { Match, Mode } from '../Match';
import { COLORS, CROSSBAR, G, HUD_H, POST_HALF, VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { dotted, rugbyBall, text, textOutline } from '../render/draw';
import { FRAME } from '../render/sprites';
import { displayName } from '../../data/positions';

const HORIZON = 84;
const F = 210; // focal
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

  constructor(m: Match, x: number, y: number, type: 'conversion' | 'penalty') {
    this.m = m;
    this.type = type;
    this.spot = { x, y };
    if (type === 'conversion') {
      this.offset = 35 - clamp(y, 2, 68);
      this.dist = 12 + Math.abs(this.offset) * 0.35;
    } else {
      this.offset = 35 - clamp(y, 2, 68);
      this.dist = Math.max(8, 100 - x);
    }
    this.wind = m.rng.range(-3.5, 3.5);
    this.ball = { d: 0, l: 0, h: 0.15 };
  }

  get kicker() { return this.m.kicker; }
  hudRight() { return this.type === 'conversion' ? 'TRANSFORMACIÓN' : `GOLPE A PALOS ${Math.round(this.dist)}M`; }

  update(dt: number) {
    this.t += dt;
    if (this.state === 'flight') {
      this.vel.h -= G * dt;
      this.vel.l += this.wind * 0.35 * dt * (1 - this.kicker.attr.kicking / 16);
      const pd = this.ball.d;
      this.ball.d += this.vel.d * dt;
      this.ball.l += this.vel.l * dt;
      this.ball.h += this.vel.h * dt;
      if (pd < this.dist && this.ball.d >= this.dist) {
        const inside = Math.abs(this.ball.l - this.offset) < POST_HALF - 0.1;
        this.success = inside && this.ball.h > CROSSBAR;
      }
      if (this.ball.h <= 0 || this.ball.d > this.dist + 15) {
        if (this.ball.d < this.dist) this.success = false;
        this.state = 'result';
        this.resultT = 0;
        this.announce();
      }
    } else if (this.state === 'result') {
      this.resultT += dt;
    }
  }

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
      if (this.type === 'penalty' && !this.success) m.oppBall(78, 'dropout', true);
      else m.restart(1);
    });
  }

  private kick(dx: number, dy: number, dtMs: number) {
    const k = this.kicker.attr.kicking;
    const rng = this.m.rng;
    const len = Math.hypot(dx, dy);
    const power = clamp((len / 150) * (0.85 + clamp(220 / Math.max(80, dtMs), 0, 1.2) * 0.25), 0.15, 1.25);
    const maxRange = 30 + k * 4.5;
    const range = power * maxRange;
    const angle = (35 * Math.PI) / 180;
    const v = Math.sqrt((range * G) / Math.sin(2 * angle));
    const aim = Math.atan2(this.offset, this.dist) + (Math.atan2(dx, -dy) - this.postsAngle()) * 0.45 + rng.normal(0, 0.012 + (11 - k) * 0.006);
    this.vel = { d: v * Math.cos(angle) * Math.cos(aim), l: v * Math.cos(angle) * Math.sin(aim), h: v * Math.sin(angle) };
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
  private proj(d: number, l: number, h: number) {
    const z = d + CAM_BACK;
    const s = F / Math.max(0.5, z);
    return { x: VIEW_W / 2 + l * s, y: HORIZON + (CAM_H - h) * s, s };
  }

  renderScene(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    // Cielo
    const sky = ['#5EA8E8', '#6EB4EC', '#80C0EF', '#93CBF2', '#A7D6F5'];
    sky.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, HUD_H + i * 10, VIEW_W, 10); });
    // Grada al fondo
    ctx.fillStyle = '#3B3F4A';
    ctx.fillRect(0, HORIZON - 22, VIEW_W, 22);
    for (let x = 0; x < VIEW_W; x += 3) for (let r = 0; r < 4; r++) {
      const cols = m.theme.crowdColors;
      ctx.fillStyle = cols[(x * 7 + r * 13) % cols.length];
      ctx.fillRect(x, HORIZON - 20 + r * 5 + (this.success && this.state === 'result' && (x + r) % 2 ? -1 : 0), 2, 2);
    }
    ctx.fillStyle = COLORS.pink;
    ctx.fillRect(0, HORIZON - 4, VIEW_W, 4);
    // Césped en perspectiva por franjas
    for (let y = HORIZON; y < 270; y++) {
      const z = (F * CAM_H) / Math.max(0.01, y - HORIZON + 0.5) - CAM_BACK;
      const band = Math.floor((z + 1000) / 5) % 2;
      ctx.fillStyle = band ? COLORS.grassDark : COLORS.grassLight;
      ctx.fillRect(0, y, VIEW_W, 1);
    }
    // Línea de ensayo / marca de palos
    const a = this.proj(this.dist, -40, 0), b = this.proj(this.dist, 40, 0);
    ctx.fillStyle = '#F4F4F4';
    ctx.fillRect(0, Math.round(a.y), VIEW_W, 1);
    void b;
    // Postes
    const pl = this.proj(this.dist, this.offset - POST_HALF, 0);
    const pr = this.proj(this.dist, this.offset + POST_HALF, 0);
    const bar = this.proj(this.dist, this.offset, CROSSBAR);
    const top = this.proj(this.dist, this.offset, 12);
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
    const kx = VIEW_W / 2 - 26 - (this.state !== 'aim' ? 8 : 0), ky = 262;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, Math.round(kx - (kk.sprite.w * sc) / 2), Math.round(ky - kk.sprite.h * sc), kk.sprite.w * sc, kk.sprite.h * sc);
    const tee = this.proj(0, 0, 0);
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
    const r = Math.max(2, bp.s * 0.18);
    const onTee = this.state === 'aim' || (this.ball.d < 0.3 && this.ball.h < 0.4);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(Math.round(gs.x - r), Math.round(gs.y), Math.round(r * 2), Math.max(1, Math.round(r / 2)));
    if (onTee) {
      // de pie sobre el tee, ligeramente inclinado hacia los palos
      const rl = Math.max(4, r * 1.55), rs = Math.max(3, r);
      rugbyBall(ctx, tx, ty - 9 - rl + 1, rl, rs, 0.12);
    } else {
      // en vuelo: gira sobre sí mismo
      rugbyBall(ctx, bp.x, bp.y - r, Math.max(2.5, r * 1.5), Math.max(1.6, r), this.t * 9);
    }

    // Viento
    const wkmh = Math.round(Math.abs(this.wind) * 3.6);
    text(ctx, `VIENTO ${wkmh} KM/H`, 8, HUD_H + 6, '#FFFFFF');
    const ax = 16, ay = HUD_H + 20, len = Math.round(this.wind * 6);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(Math.min(ax, ax + len) + 20, ay, Math.abs(len) + 1, 2);
    ctx.fillRect(ax + 20 + len + (len > 0 ? 0 : -2), ay - 2, 3, 6);
    text(ctx, `${displayName(kk.p)} · PAT ${kk.attr.kicking}`, VIEW_W - 8, HUD_H + 6, '#FFD54F', 'right');
    text(ctx, `${Math.round(this.dist)}M · ${this.offset > 0 ? 'PALOS A LA DCHA.' : this.offset < 0 ? 'PALOS A LA IZDA.' : 'CENTRADO'}`, VIEW_W - 8, HUD_H + 16, '#FFFFFF', 'right');

    if (this.state === 'aim') {
      if (this.start && this.cur) {
        dotted(ctx, this.start.x, this.start.y, this.cur.x, this.cur.y, '#FFD54F', 3);
        const dx = this.cur.x - this.start.x, dy = this.cur.y - this.start.y;
        const ang = Math.atan2(dx, -dy);
        dotted(ctx, tee.x, tee.y, tee.x + Math.sin(ang) * 160, tee.y - Math.cos(ang) * 160, 'rgba(255,255,255,0.6)', 5);
      } else {
        const bob = Math.round(Math.sin(this.t * 5) * 3);
        textOutline(ctx, 'DESLIZA HACIA ARRIBA', VIEW_W / 2, 96 + bob, '#FFFFFF');
        text(ctx, 'DIRECCIÓN = ÁNGULO · LONGITUD/VELOCIDAD = POTENCIA', VIEW_W / 2, 116, '#FFD54F', 'center');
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
      const need = (this.dist + 6) / (30 + this.kicker.attr.kicking * 4.5);
      const L = clamp(need, 0.3, 1.2) * 150;
      const a = this.postsAngle();
      this.kick(Math.sin(a) * L, -Math.cos(a) * L, 220);
    }
  }
}
