import type { Match, Mode } from '../Match';
import { Ent, formation } from '../entities';
import { VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { panel, text, textOutline } from '../render/draw';

const CALLS = ['AGACHAR', 'AGARRAR', '¡EMPUJA!'];

/** Melé: minijuego de ritmo. Toca (o desliza) cuando el cursor pase por la zona verde. */
export class ScrumMode implements Mode {
  name = 'SCRUM';
  clockRunning = false;
  showField = true;
  m: Match;
  x: number; y: number;
  userFeed: boolean;
  beat = 0;
  cur = 0; // fase del cursor
  accs: number[] = [];
  zoneW: number;
  push = 0;
  state: 'intro' | 'beats' | 'push' | 'done' = 'intro';
  t = 0;
  flashT = 0;
  lastAcc = -1;
  resultWin = false;

  constructor(m: Match, x: number, y: number, userFeed: boolean) {
    this.m = m; this.x = x; this.y = y; this.userFeed = userFeed;
    const pack = m.user.filter((e) => e.pos <= 8);
    const scrumU = pack.reduce((s, e) => s + (e.attr.scrum + e.attr.strength) / 2, 0) / pack.length;
    this.zoneW = clamp(20 + (scrumU - m.oppLevel) * 3 + (userFeed ? 4 : 0), 8, 40);
    this.layout();
    m.ball.holder = null; m.ball.state = 'dead';
    m.ball.x = x; m.ball.y = y + 1.6; m.ball.z = 0;
    m.snapCamera();
  }

  focus() { return { x: this.x, y: this.y, lead: 0 }; }
  hudRight() { return this.userFeed ? 'MELÉ | INTRODUCE NOSOTROS' : 'MELÉ | INTRODUCE RIVAL'; }

  /** Coloca a los dos equipos según la jugada de la línea pedida. */
  lineUp() { this.layout(); }

  private layout() {
    const m = this.m;
    const pk = (e: Ent, dx: number, dy: number, dir: 1 | -1) => {
      e.x = e.tx = this.x + dx * dir + this.push * 0.6; e.y = e.ty = this.y + dy;
      e.vx = e.vy = 0; e.facing = dir; if (e.state !== 'out') e.state = 'run';
    };
    const rel: Record<number, [number, number]> = { 1: [-0.5, -0.9], 2: [-0.5, 0], 3: [-0.5, 0.9], 4: [-1.3, -0.45], 5: [-1.3, 0.45], 6: [-1.5, -1.3], 7: [-1.5, 1.3], 8: [-2.2, 0] };
    for (const e of m.user) { const r = rel[e.pos]; if (r) pk(e, r[0], r[1], 1); }
    for (const e of m.opp) { const r = rel[e.pos]; if (r) pk(e, r[0], r[1], -1); }
    // Medios y tres cuartos, ya en la forma en la que van a jugar al salir el balón (nadie se recoloca luego): los de
    // quien introduce, según su jugada; los otros, enfrente, a cinco metros del pie de su melé
    const [att, def] = this.userFeed ? [m.user, m.opp] : [m.opp, m.user];
    const dir = this.userFeed ? 1 : -1;
    const f = formation(att, def, this.x - dir * 2.7, this.y, dir, 'scrum', undefined, { line: this.userFeed ? m.playCall : undefined });
    for (const e of m.all) {
      const t = f.targets.get(e);
      if (e.pos <= 8 || !t) continue;
      const own = att.includes(e);
      if (e.pos === 9) { e.tx = this.x - (own ? dir : -dir) * 1.2; e.ty = this.y + (own ? 2.2 : -2.2); continue; }
      e.tx = own ? t.x : this.x + dir * Math.max(7.8, (t.x - this.x) * dir); e.ty = t.y;
    }
  }

  update(dt: number) {
    const m = this.m;
    this.t += dt;
    this.flashT = Math.max(0, this.flashT - dt);
    for (const e of m.all) {
      if (e.pos > 8 && e.canAct) e.hustle(e.tx, e.ty, dt);
      e.integrate(dt);
    }
    if (this.state === 'intro') { if (this.t > 0.8) { this.state = 'beats'; this.t = 0; } return; }
    if (this.state === 'beats') {
      const speed = 2.2 + this.beat * 0.6 + Math.min(m.oppLevel, 16) * 0.08;
      this.cur += dt * speed;
      if (this.cur > Math.PI * 4) { this.registerTap(true); }
      return;
    }
    if (this.state === 'push') {
      const target = this.resultWin ? 1.4 : -1.4;
      this.push += (target - this.push) * Math.min(1, dt * 2);
      this.layout();
      // el medio melé ganador va a la base de la melé para sacar en cuanto salga el balón
      const nine = (this.resultWin ? m.user : m.opp).find((e) => e.pos === 9);
      if (nine) { nine.tx = this.baseX(this.resultWin ? 1 : -1); nine.ty = this.y + 0.6; }
      if (this.t > 1.4) { this.state = 'done'; this.finish(); }
      this.t += 0;
    }
  }

  private cursorPos() { return (Math.sin(this.cur) + 1) / 2; } // 0..1

  private registerTap(timeout = false) {
    if (this.state !== 'beats') return;
    const W = 200;
    const pos = this.cursorPos() * W;
    const d = Math.abs(pos - W / 2);
    const acc = timeout ? 0 : clamp(1 - d / (this.zoneW * 1.6), 0, 1);
    this.accs.push(acc);
    this.lastAcc = acc;
    this.flashT = 0.35;
    if (acc > 0.5) sfx.good(); else sfx.bad();
    this.push += (acc - 0.5) * 0.6;
    this.layout();
    this.beat++;
    this.cur = this.m.rng.range(0, Math.PI * 2);
    if (this.beat >= 3) this.resolve();
  }

  private resolve() {
    const m = this.m;
    const pack = m.user.filter((e) => e.pos <= 8);
    const rating = pack.reduce((s, e) => s + e.attr.scrum * 0.6 + e.attr.strength * 0.4, 0) / pack.length;
    const acc = this.accs.reduce((s, a) => s + a, 0) / this.accs.length;
    const su = acc * 6 + rating * 0.5;
    const so = Math.min(m.oppLevel, 16) * 0.55 + m.rng.range(0, 2.2) + 1.2;
    this.resultWin = this.userFeed ? su >= so - 2.2 : su > so + 1.2;
    this.dominance = su - so;
    this.state = 'push';
    this.t = 0;
    sfx.tackle();
  }
  dominance = 0;

  /** Base de la melé (detrás del 8) del equipo que ataca en sentido dir. */
  private baseX(dir: 1 | -1) { return this.x + this.push * 0.6 - dir * 3.0; }

  private finish() {
    const m = this.m;
    if (this.resultWin) {
      m.stats.scrumsWon++;
      if (this.dominance > 3.2 && m.rng.chance(0.5)) {
        sfx.whistle();
        m.banner('¡MELÉ DOMINANTE!', 'Golpe de castigo a favor', 1.4, '#7CFC6A', () => m.penalty(this.x, this.y, 'Melé dominante'));
        return;
      }
      // el juego sigue: el 9 recoge en la base y se juega la jugada pedida
      sfx.good();
      m.float(this.userFeed ? 'MELÉ GANADA' : '¡MELÉ ROBADA!', this.x, this.y, '#7CFC6A');
      m.userBall(this.baseX(1) + 0.3, this.y, 'scrum', false, { continuous: true, play: this.userFeed ? m.playCall : undefined });
    } else {
      m.stats.scrumsLost++;
      if (this.userFeed) m.stats.turnoversLost++;
      m.say('¡Empujad, que parecéis de mantequilla!');
      sfx.bad();
      m.float('MELÉ PERDIDA', this.x, this.y, '#FF7043');
      m.oppBall(this.baseX(-1), 'scrum', false, { continuous: true, y: this.y });
    }
  }

  pointerDown() { if (this.state === 'beats') this.registerTap(); }
  key(code: string, down: boolean) { if (down && (code === 'Space' || code === 'Enter' || code === 'ArrowUp')) this.registerTap(); }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const W = 200, x0 = VIEW_W / 2 - W / 2, y0 = 214;
    panel(ctx, x0 - 8, y0 - 22, W + 16, 46, '#FFD54F');
    text(ctx, `MELÉ · ${this.userFeed ? 'INTRODUCIMOS' : 'INTRODUCE RIVAL'}`, VIEW_W / 2, y0 - 19, '#FFD54F', 'center');
    ctx.fillStyle = '#222';
    ctx.fillRect(x0, y0, W, 10);
    ctx.fillStyle = '#2E7D32';
    ctx.fillRect(Math.round(x0 + W / 2 - this.zoneW), y0, Math.round(this.zoneW * 2), 10);
    ctx.fillStyle = '#7CFC6A';
    ctx.fillRect(Math.round(x0 + W / 2 - this.zoneW * 0.35), y0, Math.round(this.zoneW * 0.7), 10);
    if (this.state === 'beats') {
      const cx = x0 + this.cursorPos() * W;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(Math.round(cx) - 1, y0 - 3, 3, 16);
    }
    for (let i = 0; i < 3; i++) {
      const a = this.accs[i];
      ctx.fillStyle = a === undefined ? '#444' : a > 0.7 ? '#7CFC6A' : a > 0.4 ? '#FFD54F' : '#FF5252';
      ctx.fillRect(x0 + W / 2 - 18 + i * 13, y0 + 14, 10, 4);
    }
    if (this.state === 'beats' || this.state === 'intro') {
      const call = CALLS[Math.min(2, this.beat)];
      textOutline(ctx, this.state === 'intro' ? '¡PREPARADOS!' : call, VIEW_W / 2, 36, '#FFFFFF');
      text(ctx, 'TOCA CUANDO EL CURSOR ESTÉ EN VERDE', VIEW_W / 2, 56, '#FFD54F', 'center');
    }
    if (this.flashT > 0 && this.lastAcc >= 0) {
      const lbl = this.lastAcc > 0.7 ? '¡PERFECTO!' : this.lastAcc > 0.4 ? 'BIEN' : 'MAL';
      textOutline(ctx, lbl, VIEW_W / 2, 70, this.lastAcc > 0.4 ? '#7CFC6A' : '#FF5252', '#000', 'center', false);
    }
  }
}
