import type { Match, Mode } from '../Match';
import { SHORT_POD, type Ent } from '../entities';
import { HUD_H, PLAY_H, VIEW_H, VIEW_W, WORLD_H, wy } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { drawButton, hit, text, textOutline, type Button } from '../render/draw';
import { DEFAULT_LINE, LINEOUT_POD_PLAYS, LINE_PLAYS, isPodPlay, playColor, playHelp, playLabel, type PlayCall } from '../plays';
import { drawRoutes, playRoutes } from '../routes';
import { LineoutMode } from './Lineout';
import { isHouse } from '../../data/special';

/** Una opción del panel: su botón, si está puesta, de qué color se pone, qué hace al tocarla y su explicación. */
interface Opt { b: Button; on: () => boolean; color: string; pick: () => void; help: string }
interface Row { label: string; opts: Opt[] }

/** Panel de opciones: ancho, columna de las etiquetas, cabecera y alto de cada fila y de sus botones. */
const PANEL = { w: 404, label: 66, head: 17, row: 25, bh: 20 };

/**
 * Pausa de colocación antes de una jugada (cambio de posesión, melé, touch, saque...).
 * Los jugadores van corriendo a su sitio real (sin teletransportes) mientras una tarjeta
 * explica qué va a pasar. Se sigue al tocar la pantalla (o solo, pasado un rato).
 * En la melé y la touch propias se elige aquí la jugada de la línea y, en la touch, si es completa o
 * reducida (con los delanteros que sobran se monta una tripleta, que también elige jugada).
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
  /** Opciones de la melé o la touch propias (vacío si no hay nada que elegir). */
  rows: Row[] = [];
  /** Explicación de lo último que se ha tocado (al principio, de la jugada puesta). */
  private help = '';

  constructor(m: Match, next: Mode, dest: Map<Ent, { x: number; y: number }>, title: string, sub: string, color: string, plays = false) {
    this.m = m; this.next = next; this.dest = dest;
    this.title = title; this.sub = sub; this.color = color;
    if (plays && !m.noPlays) {
      if (isPodPlay(m.playCall)) m.playCall = DEFAULT_LINE;
      this.help = playHelp(m.playCall);
      this.build();
    }
  }

  /** Filas del panel según lo que se puede elegir ahora. */
  private build() {
    const m = this.m;
    const gqj = isHouse(m.cfg.userTeam.teamId);
    const opt = (label: string, color: string, help: string, on: () => boolean, pick: () => void): Opt =>
      ({ b: { id: label, x: 0, y: 0, w: 0, h: PANEL.bh, label }, color, help, on, pick });
    const play = (c: PlayCall, on: () => boolean, pick: () => void) => opt(playLabel(c, gqj), playColor(c), playHelp(c), on, pick);
    this.rows = [];
    if (this.next instanceof LineoutMode) {
      this.rows.push({ label: 'TOUCH', opts: [
        opt('COMPLETA', '#2B6CB0', 'Completa: todos los delanteros en la fila', () => !m.touchShort, () => { m.touchShort = false; }),
        opt('REDUCIDA', '#2B6CB0', 'Reducida: cuatro en la fila y tripleta con los que sobran', () => m.touchShort, () => { m.touchShort = true; }),
      ] });
      if (m.touchShort) this.rows.push({ label: 'TRIPLETA', opts: LINEOUT_POD_PLAYS.map((c) => play(c, () => m.touchPod === c, () => { m.touchPod = c; })) });
    }
    this.rows.push({ label: 'LÍNEA', opts: LINE_PLAYS.map((c) => play(c, () => m.playCall === c, () => { m.playCall = c; })) });
    this.layoutRows();
  }

  /** Panel arriba o, si la melé o la touch se están formando en la parte alta de la pantalla, abajo (sin taparlas). */
  private box() {
    const h = PANEL.head + this.rows.length * PANEL.row + 13;
    const f = this.focus();
    const cam = clamp(wy(f.y) - PLAY_H / 2 - 10, 0, WORLD_H - PLAY_H);
    const top = HUD_H + 4, low = wy(f.y) - cam + HUD_H - 35 < top + h;
    return { x: Math.round(VIEW_W / 2 - PANEL.w / 2), y: low ? VIEW_H - 6 - h : top, w: PANEL.w, h };
  }

  private layoutRows() {
    const p = this.box();
    const x0 = p.x + PANEL.label, W = p.w - PANEL.label - 8, gap = 5;
    this.rows.forEach((r, i) => {
      const w = Math.floor((W - gap * (r.opts.length - 1)) / r.opts.length);
      r.opts.forEach((o, k) => { o.b.x = x0 + k * (w + gap); o.b.y = p.y + PANEL.head + i * PANEL.row; o.b.w = w; });
    });
  }

  /** Cambia una opción: los jugadores se van a su nuevo sitio y se vuelve a esperar a que se coloquen. */
  private pick(o: Opt) {
    sfx.click();
    this.help = o.help;
    if (o.on()) return;
    o.pick();
    if (this.next.lineUp) this.dest = this.m.spots(() => this.next.lineUp!());
    this.settledT = 0;
    if (this.readyT >= 0) this.readyT = this.t;
    this.build();
  }

  viewK() { return this.next.viewK?.() ?? 1; }
  focus() { return this.next.focus ? this.next.focus() : { x: this.m.ball.x, y: this.m.ball.y, lead: 0 }; }
  hudRight() { return this.title; }

  update(dt: number) {
    const m = this.m;
    this.t += dt;
    let far = 0;
    for (const e of m.all) {
      const d = this.dest.get(e);
      if (!d || e.state === 'out') continue;
      if (e.state !== 'run' && e.timer <= 0.05) e.state = 'run';
      if (e.state === 'run') e.moveTo(d.x, d.y, Math.max(e.maxSpeed, 6) * 1.45 * this.hurry, dt * this.hurry, 26 * this.hurry, 4);
      e.integrate(dt * this.hurry);
      far = Math.max(far, e.dist(d.x, d.y));
    }
    m.ball.follow();
    if (far < 0.8) this.settledT += dt; else this.settledT = 0;
    // listo cuando todos están en su sitio (o pasado un máximo prudente)
    if (this.readyT < 0 && (this.settledT > 0.15 || this.t > 3.4)) { this.readyT = this.t; sfx.beat(); }
    if (this.readyT >= 0 && this.t - this.readyT > this.wait) this.go();
  }

  /** Lo que se espera, ya colocados, antes de jugar solo (con opciones que elegir, más). */
  private get wait() { return this.rows.length ? 5 : 2.6; }

  private go() {
    if (this.m.mode !== this) return;
    for (const [e, d] of this.dest) {
      if (e.state === 'out') continue;
      e.x = d.x; e.y = d.y; e.vx = e.vy = 0;
      if (e.state !== 'bound') e.state = 'run';
    }
    this.m.ball.follow();
    this.m.mode = this.next;
  }

  pointerDown(x: number, y: number) {
    for (const r of this.rows) for (const o of r.opts) if (hit(o.b, x, y, 2)) { this.pick(o); return; }
    if (this.readyT >= 0) { sfx.click(); this.go(); }
    else this.hurry = 2.5; // acelera la colocación (sin teletransportes)
  }
  key(code: string, down: boolean) { if (down && this.readyT >= 0 && (code === 'Space' || code === 'Enter')) this.go(); }

  /** Flechas de por dónde va a ir cada uno en lo que se ha elegido (la tripleta y la línea), desde el sitio al que está yendo. */
  renderUnder(ctx: CanvasRenderingContext2D) {
    if (!this.rows.length) return;
    const m = this.m;
    const f = this.focus();
    const side = f.y <= 35 ? 1 : -1;
    const at = (n: number) => { const e = m.user.find((u) => u.pos === n && u.state !== 'out'); return (e && this.dest.get(e)) ?? null; };
    const short = this.next instanceof LineoutMode && this.next.short;
    if (short) {
      const [tip, inside, outside] = SHORT_POD.map(at);
      drawRoutes(ctx, m, playRoutes(m.touchPod, { at, side, pod: tip && { tip, inside, outside } }));
    }
    const ten = short && m.touchPod === 'negro'; // la del 10 ya está dibujada: recibe de la punta
    drawRoutes(ctx, m, playRoutes(m.playCall, { at, side }).filter((r) => !ten || r.n !== 10));
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    if (this.rows.length) { this.drawPanel(ctx); return; }
    const w = 260, x0 = Math.round(VIEW_W / 2 - w / 2), y0 = 30;
    ctx.fillStyle = 'rgba(5,5,5,0.86)';
    ctx.fillRect(x0, y0, w, 52);
    ctx.fillStyle = this.color;
    ctx.fillRect(x0, y0, w, 2);
    // la raya de abajo se gasta hasta que se juega solo
    const left = this.readyT >= 0 ? Math.max(0, 1 - (this.t - this.readyT) / this.wait) : 1;
    ctx.fillRect(x0, y0 + 50, Math.round(w * left), 2);
    textOutline(ctx, this.title, VIEW_W / 2, y0 + 6, this.color);
    text(ctx, this.sub, VIEW_W / 2, y0 + 26, '#FFFFFF', 'center');
    this.drawStatus(ctx, 'TOCA PARA JUGAR', VIEW_W / 2, y0 + 38, 'center');
  }

  private drawStatus(ctx: CanvasRenderingContext2D, go: string, x: number, y: number, align: CanvasTextAlign) {
    const ready = this.readyT >= 0, blink = Math.floor(this.m.t * 2.5) % 2 === 0;
    text(ctx, ready ? (blink ? go : '') : 'COLOCÁNDOSE...', x, y, ready ? '#FFD54F' : '#9E9E9E', align);
  }

  /** Melé o touch propia: título, opciones y explicación de la última que se ha tocado, todo junto y compacto. */
  private drawPanel(ctx: CanvasRenderingContext2D) {
    this.layoutRows(); // la vista puede ensancharse durante el partido
    const p = this.box();
    ctx.fillStyle = 'rgba(5,5,5,0.86)';
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = this.color;
    ctx.fillRect(p.x, p.y, p.w, 1);
    text(ctx, `${this.title} PROPIA`, p.x + 8, p.y + 5, this.color);
    this.drawStatus(ctx, 'TOCA EL CAMPO PARA JUGAR', p.x + p.w - 8, p.y + 5, 'right');
    for (const r of this.rows) {
      text(ctx, r.label, p.x + 8, r.opts[0].b.y + 6, '#FFFFFF');
      for (const o of r.opts) {
        const on = o.on();
        o.b.color = on ? o.color : '#3A3A44';
        drawButton(ctx, o.b, on);
        if (on) { ctx.fillStyle = '#FFD54F'; ctx.fillRect(o.b.x, o.b.y + o.b.h + 2, o.b.w, 1); }
      }
    }
    text(ctx, this.help, VIEW_W / 2, p.y + p.h - 12, '#FFFFFF', 'center');
    // se juega solo pasado un rato: la raya de abajo se va gastando (como en el panel del primer ruck)
    if (this.readyT >= 0) {
      const left = Math.max(0, 1 - (this.t - this.readyT) / this.wait);
      ctx.fillStyle = '#FFD54F';
      ctx.fillRect(p.x, p.y + p.h - 2, Math.round(p.w * left), 2);
    }
  }
}
