import type { Match, Mode } from '../Match';
import { VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { drawButton, hit, panel, text, type Button } from '../render/draw';

/** Golpe de castigo a favor: a palos, a touch o jugar rápido. */
export class PenaltyChoice implements Mode {
  name = 'PENALTY';
  menuOpen() { return true; }
  clockRunning = false;
  showField = true;
  m: Match;
  x: number; y: number;
  reason: string;
  buttons: Button[];

  constructor(m: Match, x: number, y: number, reason: string) {
    this.m = m; this.x = x; this.y = y; this.reason = reason;
    const k = m.kicker.attr.kicking;
    const dist = Math.hypot(100 - x, (35 - y) * 0.6);
    const inRange = dist < 30 + k * 4.5 - 6 && x > 45;
    this.buttons = [
      { id: 'goal', x: VIEW_W / 2 - 150, y: 222, w: 96, h: 24, label: 'A PALOS (3)', color: '#1E7F43', disabled: !inRange },
      { id: 'touch', x: VIEW_W / 2 - 48, y: 222, w: 96, h: 24, label: 'A TOUCH', color: '#FF4FA3' },
      { id: 'tap', x: VIEW_W / 2 + 54, y: 222, w: 96, h: 24, label: 'RÁPIDO', color: '#37474F' },
    ];
    m.ball.holder = null; m.ball.state = 'dead'; m.ball.x = x; m.ball.y = y; m.ball.z = 0;
    for (const e of m.all) if (e.state === 'cheer') e.state = 'run';
    m.say(this.m.rng.chance(0.5) ? '¡A palos, que hay que sumar!' : '¡A touch, valientes!');
  }

  focus() { return { x: this.x, y: this.y, lead: 40 }; }
  hudRight() { return 'GOLPE DE CASTIGO'; }

  update(dt: number) { for (const e of this.m.all) { e.steer(0, 0, dt, 6); e.integrate(dt); } }

  choose(id: string) {
    const m = this.m;
    sfx.click();
    if (id === 'goal') m.goalKick(this.x, this.y, 'penalty');
    else if (id === 'touch') {
      const gain = 14 + m.kicker.attr.kicking * 2.6 + m.rng.range(-4, 4);
      const nx = clamp(this.x + gain, 5, 95);
      sfx.kick();
      m.banner('PATADA A TOUCH', `+${Math.round(nx - this.x)} m · saque nuestro`, 1.2, '#FFFFFF', () => m.lineout(nx, this.y < 35 ? 'top' : 'bottom', true));
    } else m.userBall(this.x, this.y, 'tap', false);
  }

  pointerDown(x: number, y: number) { for (const b of this.buttons) if (hit(b, x, y)) this.choose(b.id); }
  key(code: string, down: boolean) {
    if (!down) return;
    if (code === 'Digit1' && !this.buttons[0].disabled) this.choose('goal');
    if (code === 'Digit2') this.choose('touch');
    if (code === 'Digit3') this.choose('tap');
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    [-150, -48, 54].forEach((dx, i) => { if (this.buttons[i]) this.buttons[i].x = VIEW_W / 2 + dx; });
    panel(ctx, VIEW_W / 2 - 160, 190, 320, 62, '#FFD54F');
    text(ctx, 'GOLPE DE CASTIGO A FAVOR', VIEW_W / 2, 194, '#FFD54F', 'center');
    text(ctx, this.reason, VIEW_W / 2, 206, '#FFFFFF', 'center');
    for (const b of this.buttons) drawButton(ctx, b);
  }
}
