import type { Match, Mode } from '../Match';
import type { Ent } from '../entities';
import { VIEW_W } from '../constants';
import { sfx } from '../audio';
import { drawButton, hit, text, textOutline, type Button } from '../render/draw';
import { DEFAULT_LINE, LINE_PLAYS, isPodPlay, playColor, playHelp, playLabel, type PlayCall } from '../plays';

/**
 * Pausa de colocación antes de una jugada (cambio de posesión, melé, touch, saque...).
 * Los jugadores caminan a su sitio real (sin teletransportes) mientras una tarjeta
 * explica qué va a pasar. Se sigue al tocar la pantalla (o solo, pasado un rato).
 */
export class ArrangeMode implements Mode {
  name = 'ARRANGE';
  menuOpen() { return true; }
  clockRunning = false;
  showField = true;
  m: Match;
  next: Mode;
  dest: Map<Ent, { x: number; y: number }>;
  title: string;
  sub: string;
  color: string;
  t = 0;
  settledT = 0;
  readyT = -1;
  hurry = 1;
  /** Botones de jugada de la línea (solo en melé y touch propias: los delanteros están en la fase estática). */
  playBtns: { b: Button; call: PlayCall }[] = [];

  constructor(m: Match, next: Mode, dest: Map<Ent, { x: number; y: number }>, title: string, sub: string, color: string, plays = false) {
    this.m = m; this.next = next; this.dest = dest;
    this.title = title; this.sub = sub; this.color = color;
    if (plays && !m.noPlays) {
      const gqj = m.cfg.userTeam.teamId === 'GQJ';
      if (isPodPlay(m.playCall)) m.playCall = DEFAULT_LINE;
      const w = 86, gap = 6, x0 = Math.round(VIEW_W / 2 - (LINE_PLAYS.length * (w + gap) - gap) / 2);
      this.playBtns = LINE_PLAYS.map((call, i) => ({ call, b: { id: call, x: x0 + i * (w + gap), y: 112, w, h: 22, label: playLabel(call, gqj) } }));
    }
  }

  focus() { return this.next.focus ? this.next.focus() : { x: this.m.ball.x, y: this.m.ball.y, lead: 0 }; }
  hudRight() { return this.title; }

  update(dt: number) {
    const m = this.m;
    this.t += dt;
    let far = 0;
    for (const e of m.all) {
      const d = this.dest.get(e);
      if (!d) continue;
      if (e.state !== 'run' && e.timer <= 0.05) e.state = 'run';
      if (e.state === 'run') e.moveTo(d.x, d.y, Math.max(e.maxSpeed, 6) * this.hurry, dt * this.hurry, 14 * this.hurry);
      e.integrate(dt * this.hurry);
      far = Math.max(far, e.dist(d.x, d.y));
    }
    m.ball.follow();
    if (far < 0.8) this.settledT += dt; else this.settledT = 0;
    // listo cuando todos están en su sitio (o pasado un máximo prudente)
    if (this.readyT < 0 && (this.settledT > 0.3 || this.t > 4.5)) { this.readyT = this.t; sfx.beat(); }
    if (this.readyT >= 0 && this.t - this.readyT > 3.5) this.go();
  }

  private go() {
    if (this.m.mode !== this) return;
    for (const [e, d] of this.dest) { e.x = d.x; e.y = d.y; e.vx = e.vy = 0; if (e.state !== 'bound') e.state = 'run'; }
    this.m.ball.follow();
    this.m.mode = this.next;
  }

  pointerDown(x: number, y: number) {
    for (const pb of this.playBtns) {
      if (hit(pb.b, x, y, 2)) { this.m.playCall = pb.call; sfx.click(); return; }
    }
    if (this.readyT >= 0) { sfx.click(); this.go(); }
    else this.hurry = 2.5; // acelera la colocación (sin teletransportes)
  }
  key(code: string, down: boolean) { if (down && this.readyT >= 0 && (code === 'Space' || code === 'Enter')) this.go(); }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    if (this.playBtns.length) {
      const pw = 86, gap = 6, px0 = Math.round(VIEW_W / 2 - (this.playBtns.length * (pw + gap) - gap) / 2);
      this.playBtns.forEach((p, i) => { p.b.x = px0 + i * (pw + gap); });
    }
    const w = 260, x0 = Math.round(VIEW_W / 2 - w / 2), y0 = 30;
    ctx.fillStyle = 'rgba(5,5,5,0.86)';
    ctx.fillRect(x0, y0, w, 52);
    ctx.fillStyle = this.color;
    ctx.fillRect(x0, y0, w, 2);
    ctx.fillRect(x0, y0 + 50, w, 2);
    textOutline(ctx, this.title, VIEW_W / 2, y0 + 6, this.color);
    text(ctx, this.sub, VIEW_W / 2, y0 + 26, '#FFFFFF', 'center');
    const ready = this.readyT >= 0;
    const blink = Math.floor(this.m.t * 2.5) % 2 === 0;
    text(ctx, ready ? (blink ? 'TOCA PARA JUGAR' : '') : 'COLOCÁNDOSE...', VIEW_W / 2, y0 + 38, ready ? '#FFD54F' : '#9E9E9E', 'center');
    if (this.playBtns.length) {
      ctx.fillStyle = 'rgba(5,5,5,0.86)';
      { const pb0 = this.playBtns[0].b, pbN = this.playBtns[this.playBtns.length - 1].b; ctx.fillRect(pb0.x - 6, 92, pbN.x + pbN.w - pb0.x + 12, 58); }
      text(ctx, 'JUGADA DE LA LÍNEA', VIEW_W / 2, 98, '#FFD54F', 'center');
      for (const pb of this.playBtns) {
        const on = this.m.playCall === pb.call;
        pb.b.color = on ? playColor(pb.call) : '#3A3A44';
        drawButton(ctx, pb.b, on);
        if (on) { ctx.fillStyle = '#FFD54F'; ctx.fillRect(pb.b.x, pb.b.y + pb.b.h + 2, pb.b.w, 2); }
      }
      text(ctx, playHelp(this.m.playCall), VIEW_W / 2, 140, '#FFFFFF', 'center');
    }
  }
}
