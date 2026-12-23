import type { Match, Mode } from '../Match';
import { Ent, SHORT_POD, formation } from '../entities';
import { VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { drawButton, hit, panel, text, textOutline, type Button } from '../render/draw';
import { displayName } from '../../data/positions';

type Zone = 0 | 1 | 2;
const ZONES = ['DELANTE', 'MEDIO', 'ATRÁS'];
/**
 * Fila de la touch, de la banda hacia dentro (saltan el 4, el 5 y el 8). Completa: siete. Reducida: cuatro; los tres
 * que sobran (SHORT_POD) montan una tripleta en el campo. zones: metros desde la banda de cada zona de salto.
 */
const FULL = { line: [1, 4, 3, 5, 6, 7, 8], gap: 1.5, zones: [6, 10, 14] };
const SHORT = { line: [1, 4, 5, 8], gap: 1.9, zones: [7, 9, 11] };

/** Touch: selección táctica de zona + minijuego rítmico de salto y captura. */
export class LineoutMode implements Mode {
  name = 'LINEOUT';
  clockRunning = false;
  showField = true;
  m: Match;
  x: number;
  side: 'top' | 'bottom';
  userThrow: boolean;
  /** Touch reducida (solo la nuestra, si se ha pedido). */
  short = false;
  state: 'choose' | 'jump' | 'flight' | 'done' = 'choose';
  menuOpen() { return this.state === 'choose'; }
  zone: Zone = 1;
  oppZone: Zone = 1;
  meter = 0;
  meterDir = 1;
  acc = 0;
  t = 0;
  jumperU: Ent | null = null;
  jumperO: Ent | null = null;
  win = false;
  buttons: Button[];
  touchY: number;
  dirSign: number;

  constructor(m: Match, x: number, side: 'top' | 'bottom', userThrow: boolean) {
    this.m = m; this.x = x; this.side = side; this.userThrow = userThrow;
    this.touchY = side === 'top' ? 0 : 70;
    this.dirSign = side === 'top' ? 1 : -1;
    this.buttons = ZONES.map((z, i) => ({ id: 'z' + i, x: VIEW_W / 2 - 120 + i * 82, y: 222, w: 76, h: 24, label: z, color: '#1E7F43' }));
    this.lineUp();
    m.ball.holder = null; m.ball.state = 'dead';
    m.snapCamera();
  }

  focus() { return { x: this.x, y: this.touchY + this.dirSign * 10, lead: 0 }; }
  hudRight() { return this.userThrow ? 'TOUCH | SACAMOS' : 'TOUCH | SACA RIVAL'; }

  private get row() { return this.short ? SHORT : FULL; }
  /** Nivel del rival en la touch: por alto que sea, un buen salto a su tiempo se puede ganar. */
  private get L() { return Math.min(this.m.oppLevel, 16); }
  /** Quien lanza: el talonador (si no está en el campo, el primer delantero que haya). */
  private thrower(user = this.userThrow): Ent {
    const team = (user ? this.m.user : this.m.opp).filter((e) => e.state !== 'out');
    return team.find((e) => e.pos === 2) ?? team[0];
  }

  /** Coloca a los dos equipos según la touch pedida (completa o reducida) y la jugada de la línea. */
  lineUp() {
    this.short = this.userThrow && this.m.touchShort && !this.m.noPlays;
    this.layout(1);
  }

  private layout(zone: Zone) {
    const m = this.m;
    const R = this.row;
    const put = (e: Ent, x: number, y: number) => { e.tx = x; e.ty = y; e.x = x; e.y = y; e.vx = e.vy = 0; e.z = 0; if (e.state !== 'out') e.state = 'run'; };
    const inRow = (team: Ent[], dx: number) => {
      const ents = R.line.map((n) => team.find((e) => e.pos === n)).filter((e): e is Ent => !!e && e.state !== 'out');
      ents.forEach((e, i) => put(e, this.x + dx, this.touchY + this.dirSign * (5 + i * R.gap)));
      return ents;
    };
    const fwdU = inRow(m.user, -0.6), fwdO = inRow(m.opp, 0.6);
    const thrower = this.thrower(), other = this.thrower(!this.userThrow);
    put(thrower, this.x, this.touchY - this.dirSign * 0.8);
    thrower.facing = this.side === 'top' ? 1 : -1;
    put(other, this.x + (this.userThrow ? 2 : -2), this.touchY + this.dirSign * 3);
    // los demás, a 10 m y ya en la forma en la que van a jugar: la línea y, si es reducida, la tripleta de los que
    // sobran con el 10 detrás
    const [att, def] = this.userThrow ? [m.user, m.opp] : [m.opp, m.user];
    const dir = this.userThrow ? 1 : -1;
    const f = formation(att, def, this.x, this.touchY + this.dirSign * R.zones[1], dir, 'lineout', undefined, {
      pod: this.short ? this.pod() : undefined,
      line: this.userThrow ? m.playCall : undefined,
    });
    const set = new Set<Ent>([...fwdU, ...fwdO, thrower, other]);
    for (const e of m.all) {
      const t = f.targets.get(e);
      if (!t || set.has(e)) continue;
      // la formación ya los pone a los 10 m (los mismos sitios que tendrán al ganar la touch: no se recolocan)
      const back = Math.abs(t.x - this.x), own = att.includes(e);
      const deep = e.pos === 9 ? back : Math.max(10, back);
      e.tx = this.x + (own ? -dir : dir) * deep;
      e.ty = clamp(t.y, 2, 68);
    }
    this.jumperU = this.pickJumper(fwdU, zone);
    this.jumperO = this.pickJumper(fwdO, this.oppZone);
  }

  /** Tripleta con los que sobran en la touch reducida: punta, interior y el de fuera. */
  private pod(): Ent[] {
    return SHORT_POD.map((n) => this.m.user.find((e) => e.pos === n)).filter((e): e is Ent => !!e && e.canAct);
  }

  private pickJumper(ents: Ent[], zone: Zone): Ent {
    const target = this.touchY + this.dirSign * this.row.zones[zone];
    return [...ents].sort((a, b) => Math.abs(a.ty - target) - Math.abs(b.ty - target))[0];
  }

  update(dt: number) {
    const m = this.m;
    this.t += dt;
    for (const e of m.all) {
      if (e.canAct && (e.pos > 8 || (this.short && SHORT_POD.includes(e.pos)))) e.hustle(e.tx, e.ty, dt);
      e.integrate(dt);
    }
    // si nadie elige zona, se saca (o se disputa) en medio: el juego no se queda parado
    if (this.state === 'choose' && this.t > 6) this.choose(1);
    if (this.state === 'jump') {
      const speed = 1.1 + this.L * 0.06;
      this.meter += this.meterDir * dt * speed;
      if (this.meter >= 1) { this.meter = 1; this.meterDir = -1; }
      if (this.meter <= 0 && this.meterDir < 0) this.tapJump(true);
      if (this.jumperU) this.jumperU.z = this.meter * 1.6;
      if (this.jumperO && this.oppZone === this.zone) this.jumperO.z = this.meter * 1.3;
    }
    if (this.state === 'flight') {
      const k = Math.min(1, this.t / 0.7);
      const thrower = this.thrower();
      const catcher = this.win ? this.jumperU! : (this.jumperO || m.opp[0]);
      catcher.z = 2.0 * Math.sin(Math.min(1, this.t / 0.7) * Math.PI * 0.5);
      m.ball.x = thrower.x + (catcher.x - thrower.x) * k;
      m.ball.y = thrower.y + (catcher.y - thrower.y) * k;
      m.ball.z = 2 + Math.sin(k * Math.PI) * 2.5;
      if (k >= 1 && this.state === 'flight') { this.state = 'done'; this.finish(); }
    }
  }

  private choose(z: Zone) {
    if (this.state !== 'choose') return;
    const m = this.m;
    this.zone = z;
    // La IA intenta adivinar la zona (mejor cuanto mayor el nivel)
    const guessRight = m.rng.chance(this.userThrow ? 0.2 + this.L * 0.045 : 0.5);
    this.oppZone = this.userThrow ? (guessRight ? z : ((z + m.rng.int(1, 2)) % 3) as Zone) : (m.rng.int(0, 2) as Zone);
    if (!this.userThrow) {
      // si el rival lanza, la zona del rival es la de su salto; el usuario elige dónde disputar
      this.oppZone = m.rng.int(0, 2) as Zone;
    }
    this.layout(z);
    this.state = 'jump';
    this.meter = 0; this.meterDir = 1;
    sfx.click();
  }

  private tapJump(timeout = false) {
    if (this.state !== 'jump') return;
    const m = this.m;
    this.acc = timeout ? 0 : clamp(1 - Math.abs(this.meter - 0.88) / 0.3, 0, 1);
    const jumper = this.jumperU!;
    const skill = (jumper.attr.lineout + jumper.attr.catching) / 2;
    const thrower = this.thrower(true);
    if (this.userThrow) {
      const contested = this.oppZone === this.zone;
      const need = contested ? 0.45 + (this.L - skill) * 0.05 : 0.12;
      const throwOk = m.rng.chance(0.75 + thrower.attr.lineout * 0.025);
      this.win = throwOk && this.acc >= need;
    } else {
      const contested = this.oppZone === this.zone;
      this.win = contested && this.acc > 0.55 + (this.L - skill) * 0.04;
    }
    this.state = 'flight';
    this.t = 0;
    if (this.acc > 0.6) sfx.good(); else sfx.beat();
  }

  private finish() {
    const m = this.m;
    const y = this.touchY + this.dirSign * this.row.zones[this.zone];
    for (const e of m.all) e.z = 0;
    const name = this.jumperU ? displayName(this.jumperU.p) : '';
    if (this.win) {
      m.stats.lineoutsWon++;
      // el juego sigue: el saltador la baja y se la da al 9
      sfx.good();
      m.float(this.userThrow ? `TOUCH GANADA · ${name}` : `¡TOUCH ROBADA! · ${name}`, this.x, y, '#7CFC6A');
      // completa: sale la jugada de la línea; reducida: la de la tripleta de los que sobran y, detrás, la de la línea
      const pod = this.short ? this.pod() : [];
      const calls = !this.userThrow ? {} : pod.length ? { play: m.touchPod, then: m.playCall, pod } : { play: m.playCall };
      m.userBall(this.x, y, 'lineout', false, { continuous: true, carrier: this.jumperU || undefined, ...calls });
    } else {
      m.stats.lineoutsLost++;
      if (this.userThrow) { m.stats.turnoversLost++; m.say('¡Ese saque lo hago yo con los ojos cerrados!'); }
      sfx.bad();
      m.float(this.userThrow ? 'TOUCH PERDIDA' : `TOUCH ${m.cfg.oppTeam.teamId}`, this.x, y, '#FF7043');
      m.oppBall(this.x, 'lineout', false, { continuous: true, y, carrier: this.jumperO || undefined });
    }
  }

  pointerDown(x: number, y: number) {
    if (this.state === 'choose') {
      this.buttons.forEach((b, i) => { if (hit(b, x, y)) this.choose(i as Zone); });
      return;
    }
    if (this.state === 'jump') this.tapJump();
  }
  key(code: string, down: boolean) {
    if (!down) return;
    if (this.state === 'choose') {
      if (code === 'Digit1' || code === 'ArrowLeft') this.choose(0);
      if (code === 'Digit2' || code === 'ArrowUp') this.choose(1);
      if (code === 'Digit3' || code === 'ArrowRight') this.choose(2);
    } else if (this.state === 'jump' && (code === 'Space' || code === 'Enter')) this.tapJump();
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    this.buttons.forEach((b, i) => { b.x = VIEW_W / 2 - 120 + i * 82; });
    if (this.state === 'choose') {
      panel(ctx, VIEW_W / 2 - 130, 196, 260, 56, '#FFD54F');
      text(ctx, this.userThrow ? 'ELIGE ZONA DE SAQUE' : 'ELIGE ZONA A DISPUTAR', VIEW_W / 2, 202, '#FFD54F', 'center');
      for (const b of this.buttons) drawButton(ctx, b);
      return;
    }
    if (this.state === 'jump') {
      const x0 = VIEW_W - 40, y0 = 60, h = 140;
      panel(ctx, x0 - 6, y0 - 16, 30, h + 28, '#FFD54F');
      ctx.fillStyle = '#222';
      ctx.fillRect(x0, y0, 18, h);
      ctx.fillStyle = '#2E7D32';
      ctx.fillRect(x0, y0 + Math.round(h * (1 - 1)), 18, Math.round(h * 0.25));
      ctx.fillStyle = '#7CFC6A';
      ctx.fillRect(x0, y0 + Math.round(h * 0.06), 18, Math.round(h * 0.12));
      const my = y0 + Math.round(h * (1 - this.meter));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x0 - 3, my - 1, 24, 3);
      text(ctx, 'SALTO', x0 + 9, y0 - 12, '#FFD54F', 'center');
      textOutline(ctx, '¡TOCA EN LO MÁS ALTO!', VIEW_W / 2 - 20, 36, '#FFFFFF');
      text(ctx, `ZONA: ${ZONES[this.zone]}`, VIEW_W / 2 - 20, 56, '#FFD54F', 'center');
    }
  }
}
