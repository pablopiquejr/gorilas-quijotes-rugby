import type { Match, Mode } from '../Match';
import { Ent, formation, type Formation, type SetKind } from '../entities';
import { CROSSBAR, G, HUD_H, POST_HALF, PX_Y, VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { bar, dotted, drawButton, ellipse, hit, text, textOutline, type Button } from '../render/draw';
import { shortName } from '../../data/positions';

type Sub = 'setup' | 'live' | 'ruck' | 'dead';

interface Ruck {
  t: number; x: number; y: number;
  attFirst: number | null; defFirst: number | null;
  boost: number; attRun: Ent[]; defRun: Ent[]; tackled: Ent;
  /** Pulso del ruck: 1 = nuestro, 0 = suyo. Se gana tocando rápido mientras el jugador está en el suelo. */
  power: number; taps: number; flash: number;
}

/** Duración del ruck (tiempo de juego). */
const RUCK_T = 3.0;

/** PHASE_PLAY: posesión del usuario en juego abierto. */
export class OpenPlay implements Mode {
  name = 'PHASE_PLAY';
  showField = true;
  m: Match;
  sub: Sub = 'setup';
  kind: SetKind;
  bx: number; by: number;
  form: Formation;
  setupT = 0;
  carrier: Ent | null = null;
  jogT = 0;
  slowT = 0;
  evadeT = 0; dodgeT = 0; dodgeDir = 0; dodgeCd = 0;
  steerY: number | null = null;
  drag: { x: number; y: number; ty0: number; t: number; moved: number; flicked: boolean; target: Ent | null } | null = null;
  keys = { up: false, down: false };
  kickAim = false;
  aiming = false;
  aim: { x: number; y: number } | null = null;
  chasers: Ent[] = [];
  chaseT = 0;
  reactT: number;
  ruck: Ruck | null = null;
  carryStart = 0;
  deadT = 0;
  deadCb: (() => void) | null = null;
  kickLand: { x: number; y: number } | null = null;
  kickX = 0;
  looseT = 0;
  gatherT = 0;
  kickBtn: Button = { id: 'kick', x: VIEW_W - 108, y: 208, w: 48, h: 40, label: 'PATADA' };
  // izquierda del portador = hacia arriba en pantalla (ataca hacia la derecha)
  // Lado derecho: pases y patada. El lado izquierdo queda libre para moverse.
  passL: Button = { id: 'passL', x: VIEW_W - 54, y: 208, w: 48, h: 18, label: '  IZQ', color: '#3949AB' };
  passR: Button = { id: 'passR', x: VIEW_W - 54, y: 230, w: 48, h: 18, label: '  DCHA', color: '#3949AB' };
  hintT: number;
  lastBallX = 0;
  passChecked = new Set<Ent>();
  /** El 9 espera en la base del ruck hasta que el usuario actúa (o pase automático al apertura). */
  atBase = false;
  baseT = 0;

  /**
   * @param continuous tras ganar un ruck: el juego no se para ni se recoloca a nadie; el 9 (que ya
   *   ha ido a la base durante el ruck) recoge y se sigue jugando desde donde está cada uno.
   */
  constructor(m: Match, bx: number, by: number, kind: SetKind, continuous = false) {
    this.m = m;
    this.kind = kind;
    this.bx = clamp(bx, 1, 97);
    this.by = kind === 'lineout' ? by : clamp(by, 6, 64);
    const keep = kind === 'ruck' ? m.lastSide : undefined;
    this.form = formation(m.user, m.opp, this.bx, this.by, 1, kind, keep);
    m.lastSide = this.form.side;
    const L = m.oppLevel;
    this.reactT = clamp(0.75 - L * 0.045, 0.25, 0.7) + (kind === 'tap' ? 0.4 : 0);
    const b = m.ball;
    b.holder = null; b.state = 'dead'; b.x = this.bx - 0.3; b.y = this.by; b.z = 0; b.vx = b.vy = b.vz = 0;
    for (const e of m.all) {
      if (e.state === 'cheer') e.state = 'run';
      e.offsideHold = 0;
      const t = this.form.targets.get(e);
      if (t) { e.tx = t.x; e.ty = t.y; }
    }
    this.hintT = m.firstPossession && m.cfg.settings.showHints ? 7 : 0;
    m.firstPossession = false;
    m.stats.phases++;
    if (kind === 'restart' || kind === 'tap') m.snapCamera();
    if (continuous) this.goLive();
  }

  get clockRunning() { return this.sub !== 'dead'; }
  get L() { return this.m.oppLevel; }

  focus() {
    const b = this.m.ball;
    if (this.sub === 'setup') return { x: this.bx + 6, y: this.by, lead: 40 };
    return { x: b.x, y: b.y, lead: b.state === 'air' ? 30 : 70 };
  }

  hudRight() {
    const x = this.carrier ? this.carrier.x : this.m.ball.x;
    let zone: string;
    if (Math.abs(x - 78) < 3) zone = 'LÍNEA 22M';
    else if (Math.abs(x - 50) < 3) zone = 'MEDIO CAMPO';
    else if (Math.abs(x - 22) < 3) zone = '22 PROPIA';
    else if (x >= 95) zone = '¡A 5M!';
    else zone = `A ${Math.max(0, Math.round(100 - x))}M`;
    return `FASE ${this.m.phase} | ${zone}`;
  }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    const m = this.m;
    if (this.hintT > 0) this.hintT -= dt;
    if (this.sub === 'setup') this.updateSetup(dt);
    else if (this.sub === 'live') this.updateLive(dt);
    else if (this.sub === 'ruck') this.updateRuck(dt);
    else if (this.sub === 'dead') {
      for (const e of m.all) { e.steer(0, 0, dt, 8); }
      this.deadT -= dt;
      if (this.deadT <= 0 && this.deadCb) { const cb = this.deadCb; this.deadCb = null; cb(); return; }
    }
    for (const e of m.all) e.integrate(dt);
    m.ball.follow();
  }

  private updateSetup(dt: number) {
    const m = this.m;
    this.setupT += dt;
    for (const e of m.all) {
      if (!e.canAct) continue;
      const t = this.form.targets.get(e);
      if (t) e.moveTo(t.x, t.y, e.maxSpeed * (e.pos >= 9 ? 1.45 : 1.15), dt);
    }
    // Espera a que la línea de tres cuartos esté formada (máx. 2 s)
    const dur = this.kind === 'restart' ? 1.3 : 0.95;
    const formed = m.user.every((e) => e.pos < 10 || !e.canAct || (() => { const t = this.form.targets.get(e); return !t || e.dist(t.x, t.y) < 4; })());
    if (this.setupT >= dur && (formed || this.setupT >= 2)) this.goLive();
  }

  private goLive() {
    const m = this.m;
    this.sub = 'live';
    const nine = m.user.find((e) => e.pos === 9)!;
    // Si el 9 no está en su sitio (lejos), recoge el jugador más cercano al balón
    let c = nine;
    if (nine.dist(this.bx, this.by) > 4 || !nine.canAct) {
      c = m.user.filter((e) => e.canAct).sort((a, b) => a.dist(this.bx, this.by) - b.dist(this.bx, this.by))[0] || nine;
    }
    this.setCarrier(c);
    this.jogT = 0;
    this.atBase = this.kind !== 'restart';
    this.baseT = 0;
    for (const e of m.user) {
      const t = this.form.targets.get(e)!;
      e.offX = Math.min(-1.2, t.x - this.bx);
      e.offY = t.y - this.by;
      if (this.form.bound.includes(e)) { e.state = 'bound'; e.timer = 0.9; e.offX = -3; }
    }
    for (const d of m.opp) d.mark = this.form.marks.get(d) || null;
    const d9 = m.opp.find((d) => d.pos === 9);
    if (d9) d9.mark = nine;
    sfx.beat();
  }

  /** El balón sale de la base: la defensa empieza a subir. */
  private release() {
    if (!this.atBase) return;
    this.atBase = false;
    this.jogT = 0.35;
  }

  private setCarrier(e: Ent) {
    const b = this.m.ball;
    this.carrier = e;
    b.holder = e; b.state = 'held';
    this.carryStart = e.x;
    if (e.team === 0) this.m.log.carries++;
    this.passChecked.clear();
  }

  private loseCarrier() {
    if (this.carrier) {
      this.m.recordCarry(this.carrier, this.carrier.x - this.carryStart);
      if (this.carrier.x - this.carryStart >= 15) this.m.log.bigGains++;
    }
    this.carrier = null;
  }

  private updateLive(dt: number) {
    const m = this.m;
    // quien no lleva el balón recupera el aliento
    for (const e of m.all) if (e !== this.carrier || m.ball.holder !== e) e.runM = Math.max(0, e.runM - 4 * dt);
    const b = m.ball;
    this.dodgeCd -= dt; this.evadeT -= dt; this.slowT -= dt;
    if (this.jogT > 0) this.jogT -= dt;
    const c = this.carrier;

    // --- portador
    if (c && b.holder === c && c.canAct && this.atBase) {
      c.steer(0, 0, dt, 20);
      this.baseT += dt;
      if (this.baseT > 2.2) {
        const ten = m.user.find((e) => e.pos === 10 && e.canAct) || this.bestOption(this.by <= 35 ? 1 : -1);
        if (ten) this.pass(ten);
        else this.release();
      }
    } else if (c && b.holder === c && c.canAct) {
      // carrera larga: se va frenando según su Resistencia
      c.runM += Math.hypot(c.vx, c.vy) * dt;
      const tired = c.runMul;
      const speed = c.maxSpeed * tired * (this.jogT > 0 ? 0.62 : 1) * (this.slowT > 0 ? 0.6 : 1);
      let vy = 0;
      if (this.dodgeT > 0) { this.dodgeT -= dt; vy = this.dodgeDir * c.maxSpeed * tired * 1.25; }
      else if (this.steerY !== null) vy = clamp((this.steerY - c.y) * 3.5, -0.8 * speed, 0.8 * speed);
      else if (this.keys.up) vy = -0.8 * speed;
      else if (this.keys.down) vy = 0.8 * speed;
      const vx = Math.sqrt(Math.max(speed * speed * 0.3, speed * speed - vy * vy));
      c.steer(vx, vy, dt, 18);
      if (c.x >= 100) { this.scoreTry(c); return; }
      if (c.y < 0 || c.y > 70) { this.touchOut(c.x, c.y < 35 ? 'top' : 'bottom', false); return; }
    }

    // --- apoyos
    const ref = c || null;
    for (const e of m.user) {
      if (e === c || !e.canAct) continue;
      if (b.state === 'air' || b.state === 'loose') { this.chaseKick(e, dt); continue; }
      if (!ref) { e.moveTo(e.x + 1, e.y, e.maxSpeed * 0.5, dt); continue; }
      let tx = ref.x + e.offX;
      if (e.x > ref.x - 0.6) tx = ref.x - 1.6;
      const ty = clamp(this.by + e.offY + (ref.y - this.by) * 0.4, 1, 69);
      const behind = tx - e.x;
      const sp = behind > 3 ? Math.max(e.maxSpeed * 0.96, ref.maxSpeed * 1.04) : e.maxSpeed * 0.96;
      e.moveTo(tx, ty, sp, dt);
    }

    // --- defensa
    this.updateDefense(dt);

    // --- balón en pase / patada
    if (b.state === 'pass') this.updatePass(dt);
    else if (b.state === 'air' || b.state === 'loose') this.updateLooseBall(dt);

    // --- placajes
    // con el balón aún en la base del ruck no se puede placar al 9 (fuera de juego)
    if (this.carrier && b.holder === this.carrier && this.sub === 'live' && !this.atBase) {
      const cc = this.carrier;
      for (const d of m.opp) {
        if (!d.canAct) continue;
        if (d.dist(cc.x, cc.y) < 0.9) { this.resolveTackle(d, cc); break; }
      }
    }
  }

  private updateDefense(dt: number) {
    const m = this.m;
    const b = m.ball;
    const L = this.L;
    const mul = 0.84 + L * 0.026;
    if (this.reactT > 0 || this.atBase) {
      if (!this.atBase) this.reactT -= dt;
      for (const d of m.opp) {
        if (!d.canAct) continue;
        const t = this.form.targets.get(d);
        if (t) d.moveTo(t.x, t.y, d.maxSpeed * 0.6, dt);
      }
      return;
    }
    const target = this.carrier && b.holder === this.carrier ? this.carrier : null;
    const focusX = target ? target.x : (this.kickLand?.x ?? b.x);
    const focusY = target ? target.y : (this.kickLand?.y ?? b.y);
    this.chaseT -= dt;
    if (this.chaseT <= 0) {
      this.chaseT = 0.2;
      this.remark();
      const n = L >= 8 ? 2 : 1;
      const near = m.opp.filter((d) => d.canAct).sort((a, c) => a.dist(focusX, focusY) - c.dist(focusX, focusY));
      // 1 contra 1: placa primero el defensor que marca al portador; los demás siguen a su hombre
      const own = target ? m.opp.find((d) => d.canAct && d.mark === target && d.dist(target.x, target.y) < 14) : undefined;
      const extra = b.state === 'air' || b.state === 'loose' ? n + 1 : n;
      this.chasers = own ? [own, ...near.filter((d) => d !== own).slice(0, extra - 1)] : near.slice(0, extra);
    }
    const lineSpeed = 1.8 + L * 0.32;
    for (const d of m.opp) {
      if (!d.canAct) continue;
      const sp = d.maxSpeed * mul;
      if (b.state === 'air' || b.state === 'loose') {
        if (this.chasers.includes(d) || d.pos === 15 || d.pos === 11 || d.pos === 14) {
          d.moveTo(b.state === 'air' && this.kickLand ? this.kickLand.x : b.x, b.state === 'air' && this.kickLand ? this.kickLand.y : b.y, sp, dt);
        } else d.moveTo(Math.max(d.x, b.x + 6), d.y + (b.y - d.y) * 0.2, sp * 0.7, dt);
        continue;
      }
      if (b.state === 'pass' && b.pass) {
        // la defensa se desliza hacia el receptor
        const r = b.pass.to;
        if (d.mark === r || this.chasers.includes(d)) { d.moveTo(r.x + 0.8, r.y, sp, dt); continue; }
      }
      if (!target) { d.moveTo(d.x, d.y, sp * 0.3, dt); continue; }
      if (this.chasers.includes(d)) {
        const t = clamp(d.dist(target.x, target.y) / sp, 0, 0.7);
        d.moveTo(target.x + target.vx * t, target.y + target.vy * t, sp, dt);
      } else if (d.pos === 15) {
        d.moveTo(Math.min(108, Math.max(target.x + 12, d.x - 4)), target.y * 0.6 + 35 * 0.4, sp * 0.85, dt);
      } else if (d.mark && d.mark.canAct) {
        const mk = d.mark;
        const near = d.dist(target.x, target.y) < 10;
        // frente a su hombre, cerrando por dentro (hacia el balón) y subiendo para placarle si recibe
        const gapX = clamp(mk.dist(target.x, target.y) * 0.12, 1.2, 3.5);
        const tx = Math.max(mk.x + gapX, target.x - 2);
        const ty = mk.y + Math.sign(target.y - mk.y) * 0.8;
        d.moveTo(tx, ty, near ? sp : Math.min(sp, lineSpeed), dt);
      } else {
        d.moveTo(target.x + 3, target.y + (d.y - target.y) * 0.8, sp * 0.8, dt);
      }
    }
  }

  /** Reasigna marcas 1 contra 1: quien pierde a su hombre (placado, caído) coge al atacante libre más cercano. */
  private remark() {
    const m = this.m;
    const free = m.user.filter((a) => a.canAct && !m.opp.some((d) => d.canAct && d.mark === a));
    for (const d of m.opp) {
      if (!d.canAct || d.pos === 15) continue;
      if (d.mark && d.mark.canAct) continue;
      free.sort((a, c) => d.dist(a.x, a.y) - d.dist(c.x, c.y));
      const a = free.shift();
      d.mark = a || null;
    }
  }

  private resolveTackle(d: Ent, c: Ent) {
    const m = this.m;
    const rng = m.rng;
    if (this.evadeT > 0) {
      const p = clamp(0.66 + (c.attr.speed - d.attr.tackling) * 0.04 - (this.L - 5) * 0.015, 0.35, 0.92);
      if (rng.chance(p)) {
        d.state = 'stunned'; d.timer = 0.9;
        m.float('¡FINTA!', c.x, c.y, '#7CFC6A');
        m.log.dodges++;
        sfx.dodge();
        return;
      }
    }
    const pT = clamp(0.6 + (d.attr.tackling - c.attr.strength) * 0.05 + (this.L - 5) * 0.025 - (c.attr.speed - 6) * 0.015, 0.22, 0.93);
    if (rng.chance(pT)) {
      c.state = 'down'; c.timer = 2.3; c.vx *= 0.3;
      d.state = 'down'; d.timer = 0.9;
      sfx.tackle();
      const gain = Math.round(c.x - this.carryStart);
      if (gain >= 3) m.float(`+${gain}M`, c.x, c.y, '#FFD54F');
      m.log.tackled++;
      if (c.x < 40) m.log.tackledOwnHalf++;
      this.loseCarrier();
      this.startRuck(c, d);
    } else {
      d.state = 'stunned'; d.timer = 1.0;
      this.slowT = 0.35;
      m.float('¡PLACAJE ROTO!', c.x, c.y, '#7CFC6A');
      m.log.brokenTackles++;
      sfx.dodge();
    }
  }

  // ------------------------------------------------------------------ ruck
  private startRuck(tackled: Ent, tackler: Ent) {
    const m = this.m;
    const x = tackled.x, y = tackled.y;
    this.sub = 'ruck';
    m.ball.holder = tackled; m.ball.state = 'held';
    const attRun = m.user.filter((e) => e !== tackled && e.canAct).sort((a, b) => a.dist(x, y) - b.dist(x, y)).slice(0, 2);
    const defRun = m.opp.filter((e) => e !== tackler && e.canAct).sort((a, b) => a.dist(x, y) - b.dist(x, y)).slice(0, this.L >= 7 ? 2 : 1);
    this.ruck = { t: 0, x, y, attFirst: null, defFirst: null, boost: 0, attRun, defRun, tackled, power: 0.55, taps: 0, flash: 0 };
  }

  private updateRuck(dt: number) {
    const m = this.m;
    const r = this.ruck!;
    r.t += dt;
    r.boost = Math.max(0, r.boost - dt * 0.5);
    const mul = 0.84 + this.L * 0.026;
    r.attRun.forEach((e, i) => {
      if (!e.canAct) return;
      e.moveTo(r.x - 0.7, r.y + (i ? 0.7 : -0.7), e.maxSpeed * (1 + r.boost), dt);
      if (r.attFirst === null && e.dist(r.x - 0.7, r.y) < 1.4) r.attFirst = r.t;
    });
    r.defRun.forEach((e, i) => {
      if (!e.canAct || r.t < 0.35) return; // la defensa debe reorganizarse y entrar por la puerta
      e.moveTo(r.x + 0.7, r.y + (i ? 0.7 : -0.7), e.maxSpeed * mul * 0.85, dt);
      if (r.defFirst === null && e.dist(r.x + 0.7, r.y) < 1.4) r.defFirst = r.t;
    });
    // el medio melé va a la base del ruck para sacar en cuanto se gane
    const nine = m.user.find((e) => e.pos === 9 && e.canAct && e !== r.tackled && !r.attRun.includes(e));
    if (nine) nine.moveTo(r.x - 1.3, r.y, nine.maxSpeed * 1.3, dt);
    for (const e of m.user) if (e !== nine && e.canAct && !r.attRun.includes(e) && e !== r.tackled) e.moveTo(Math.min(e.x, r.x - 2), e.y, e.maxSpeed * 0.5, dt);
    for (const e of m.opp) if (e.canAct && !r.defRun.includes(e)) e.moveTo(Math.max(e.x, r.x + 2), e.y, e.maxSpeed * 0.5, dt);

    // Pulso: la defensa empuja según su nivel cuando llega; nuestros apoyos ayudan al llegar
    r.flash = Math.max(0, r.flash - dt * 4);
    const L = this.L;
    const defIn = r.defFirst !== null ? 1 : 0.35;
    const attIn = r.attFirst !== null ? 1 : 0;
    const jackal = r.defRun[0];
    const jk = jackal ? ((jackal.attr.tackling + jackal.attr.strength) / 2 - r.tackled.attr.strength) * 0.01 : 0;
    r.power = clamp(r.power - (0.05 + L * 0.016 + jk) * defIn * dt + 0.045 * attIn * dt, 0, 1);
    if (r.t < RUCK_T) return;

    // Resolución del ruck
    const rng = m.rng;
    const p = r.power;
    const pTurn = p >= 0.5 ? 0 : p < 0.3 ? 0.75 : 0.25;
    const defWins = p < 0.5;
    const pPenFor = p >= 0.75 ? 0.06 : 0.02;
    const pPenAgainst = defWins ? 0.3 : 0.005;
    const roll = rng.next();
    this.sub = 'dead';
    this.ruck = null;
    if (roll < pPenFor) {
      this.endPlay(0.4, () => { sfx.whistle(); m.penalty(r.x, r.y, 'Fuera de juego en el ruck'); });
    } else if (roll < pPenFor + pPenAgainst) {
      m.log.rucksLost++; m.log.penaltiesConceded++;
      this.endPlay(0.4, () => {
        sfx.whistle();
        m.stats.turnoversLost++;
        m.banner('GOLPE EN CONTRA', 'No soltar el balón', 1.4, '#FF7043', () => m.oppBall(r.x, 'penalty', true));
      });
    } else if (rng.chance(pTurn)) {
      m.stats.turnoversLost++;
      m.log.rucksLost++;
      sfx.bad();
      this.endPlay(0.2, () => m.banner('¡BALÓN PERDIDO!', `Jackal de ${shortName(r.defRun[0]?.p ?? r.tackled.p)}`, 1.3, '#FF7043', () => m.oppBall(r.x, 'turnover')));
    } else {
      m.phase++;
      m.log.rucksWon++;
      m.userBall(r.x, r.y, 'ruck', false);
    }
  }

  private endPlay(delay: number, cb: () => void) {
    this.sub = 'dead';
    this.deadT = delay;
    this.deadCb = cb;
    this.m.timeScale = 1;
    this.kickAim = false;
  }

  // ------------------------------------------------------------------ pase
  pass(target: Ent) {
    const m = this.m;
    const c = this.carrier;
    const b = m.ball;
    if (!c || b.holder !== c || b.state !== 'held' || target === c || !target.canAct || this.sub !== 'live') return;
    const dist = c.dist(target.x, target.y);
    if (dist > 30) { m.float('MUY LEJOS', c.x, c.y, '#FFD54F'); return; }
    const forward = target.x > c.x + 0.25; // regla deltaX <= 0
    if (forward && m.cfg.settings.forwardPassRule === 'block') {
      m.float('¡ADELANTADO!', c.x, c.y, '#FF5252');
      m.log.forwardPasses++;
      sfx.bad();
      return;
    }
    this.release();
    this.loseCarrier();
    m.log.passes++;
    if (forward) m.log.forwardPasses++;
    c.offX = -2; c.offY = c.y - this.by;
    b.state = 'pass';
    b.holder = null;
    b.pass = { from: c, to: target, t: 0, dur: clamp(dist / 17, 0.14, 0.9), sx: b.x, sy: b.y, forward };
    this.passChecked.clear();
    this.jogT = 0;
    this.steerY = null;
    sfx.pass();
  }

  private updatePass(dt: number) {
    const m = this.m;
    const b = m.ball;
    const pf = b.pass!;
    pf.t += dt;
    const k = Math.min(1, pf.t / pf.dur);
    b.x = pf.sx + (pf.to.x + pf.to.facing * 0.2 - pf.sx) * k;
    b.y = pf.sy + (pf.to.y - pf.sy) * k;
    b.z = 0.9 + Math.sin(k * Math.PI) * Math.min(1.6, pf.dur * 2.4);
    // Intercepción
    for (const d of m.opp) {
      if (!d.canAct || this.passChecked.has(d)) continue;
      if (Math.hypot(d.x - b.x, d.y - b.y) < 1.0 && b.z < 2.2) {
        this.passChecked.add(d);
        if (m.rng.chance(clamp(0.1 + (this.L - 5) * 0.025 + (d.attr.catching - 5) * 0.02, 0.04, 0.35))) {
          b.state = 'held'; b.holder = d;
          m.stats.turnoversLost++;
          sfx.bad();
          m.float('¡INTERCEPTADO!', d.x, d.y, '#FF5252');
          m.log.intercepts++;
          this.endPlay(0.5, () => m.oppBall(d.x, 'intercept'));
          return;
        }
      }
    }
    if (k < 1) return;
    const r = pf.to;
    if (pf.forward) {
      sfx.whistle();
      b.state = 'loose'; b.vx = 2; b.vy = 0; b.vz = 0; b.z = 0.3;
      this.endPlay(0.6, () => m.banner('¡PASE ADELANTADO!', 'Melé para el rival', 1.4, '#FF7043', () => m.scrum(b.x, b.y, false)));
      return;
    }
    const pressure = m.opp.some((d) => d.canAct && d.dist(r.x, r.y) < 2.2);
    const dist = Math.hypot(pf.sx - r.x, pf.sy - r.y);
    const pDrop = (0.01 + (dist / 28) * 0.06 * (((11 - pf.from.attr.passing) + (11 - r.attr.catching)) / 6) + (pressure ? 0.05 : 0)) * m.wfx.drop;
    if (!r.canAct || m.rng.chance(pDrop)) {
      // Avant
      sfx.whistle();
      b.state = 'loose'; b.holder = null; b.vx = 3; b.vy = m.rng.range(-1, 1); b.vz = 1.5; b.z = 0.8;
      m.float('¡AVANT!', r.x, r.y, '#FF5252');
      m.log.passDrops++;
      { const n = shortName(r.p); m.log.dropsBy[n] = (m.log.dropsBy[n] || 0) + 1; }
      m.say('¡Pero agárrala, hombre!');
      this.endPlay(0.8, () => m.scrum(b.x, b.y, false));
      return;
    }
    this.setCarrier(r);
  }

  // ------------------------------------------------------------------ patada
  private executeKick(tx: number, ty: number) {
    const m = this.m;
    const c = this.carrier;
    const b = m.ball;
    if (!c || b.holder !== c) return;
    const rng = m.rng;
    const k = c.attr.kicking;
    let dx = tx - c.x, dy = ty - c.y;
    let dist = Math.hypot(dx, dy);
    const maxD = 22 + k * 4.4;
    if (dist > maxD) { dx *= maxD / dist; dy *= maxD / dist; dist = maxD; }
    if (dist < 3) return;
    m.log.kicks++;
    m.log.kickMetres += Math.max(0, dx);
    const ang = Math.atan2(dy, dx) + rng.normal(0, Math.max(0.02, 0.11 - k * 0.008));
    const d2 = Math.max(4, dist + rng.normal(0, dist * Math.max(0.03, 0.12 - k * 0.008)));
    const grubber = dist < 14;
    const T = grubber ? 0.45 + dist / 32 : 1.0 + d2 / 26;
    this.release();
    this.loseCarrier();
    b.state = 'air'; b.holder = null;
    b.x = c.x + 0.4; b.y = c.y; b.z = 0.5;
    b.vx = (Math.cos(ang) * d2) / T; b.vy = (Math.sin(ang) * d2) / T; b.vz = (G * T) / 2 - 0.5 / T;
    b.bounces = 0; b.kickedBy = c; b.crossedPosts = false; b.airTime = 0;
    this.kickLand = { x: c.x + Math.cos(ang) * d2, y: c.y + Math.sin(ang) * d2 };
    this.kickX = c.x;
    this.lastBallX = b.x;
    this.looseT = 0;
    for (const e of m.user) if (e !== c && e.x > c.x) e.offsideHold = 2.5;
    c.offsideHold = 0;
    sfx.kick();
    this.kickAim = false; this.aiming = false; this.aim = null;
    m.timeScale = 1;
  }

  private chaseKick(e: Ent, dt: number) {
    const b = this.m.ball;
    if (e.offsideHold > 0) { e.moveTo(Math.min(e.x, this.kickX - 1), e.y, e.maxSpeed * 0.5, dt); return; }
    const target = b.state === 'air' && this.kickLand ? this.kickLand : b;
    const rank = this.m.user.filter((o) => o.canAct && o.offsideHold <= 0).sort((a, c) => a.dist(target.x, target.y) - c.dist(target.x, target.y)).indexOf(e);
    if (rank < 4) e.moveTo(target.x, target.y, e.maxSpeed, dt);
    else e.moveTo(Math.min(e.x + 2, target.x - 6), e.y + (target.y - e.y) * 0.2, e.maxSpeed * 0.7, dt);
  }

  private updateLooseBall(dt: number) {
    const m = this.m;
    const b = m.ball;
    const rng = m.rng;
    const prevX = b.x;
    b.airTime += dt;
    this.looseT += dt;
    b.vz -= G * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    // Drop / patada entre palos
    if (b.bounces === 0 && !b.crossedPosts && prevX < 100 && b.x >= 100 && b.state === 'air') {
      b.crossedPosts = true;
      if (Math.abs(b.y - 35) < POST_HALF && b.z > CROSSBAR) {
        m.addScore(0, 3, 'drop');
        sfx.whistle(); sfx.cheer();
        m.celebrate(0);
        this.endPlay(0.6, () => m.banner('¡DROP!', `${this.m.cfg.userTeam.teamId} ${m.score[0]} - ${m.score[1]}`, 2.0, '#FFD54F', () => m.restart(1)));
        return;
      }
    }
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < -1.4) {
        // Bote ovalado irregular
        b.bounces++;
        const h = Math.hypot(b.vx, b.vy);
        const steep = Math.abs(b.vz) / Math.max(0.1, h);
        let dev = rng.normal(0, 0.5);
        if (rng.chance(0.22)) dev += (rng.chance(0.5) ? 1 : -1) * rng.range(0.9, 2.0);
        const ang = Math.atan2(b.vy, b.vx) + dev;
        let nh = h * rng.range(0.25, 0.7) * (steep > 1.2 ? 0.6 : 1);
        let nvz = -b.vz * rng.range(0.22, 0.6);
        if (rng.chance(0.15)) { nvz = -b.vz * 0.75; nh *= 0.3; } // se levanta
        b.vx = Math.cos(ang) * nh; b.vy = Math.sin(ang) * nh; b.vz = nvz;
        b.state = 'loose';
        sfx.beat();
      } else {
        b.vz = 0;
        const h = Math.hypot(b.vx, b.vy);
        if (h > 0) { const nh = Math.max(0, h - 3.2 * dt); b.vx *= nh / h; b.vy *= nh / h; }
        b.state = 'loose';
      }
    }
    // Fuera / muerto
    if (b.y < 0 || b.y > 70) {
      const side = b.y < 35 ? 'top' : 'bottom';
      sfx.whistle();
      this.endPlay(0.5, () => m.banner('TOUCH', 'Saque de lateral rival', 1.1, '#FFFFFF', () => m.lineout(clamp(b.x, 5, 95), side, false)));
      return;
    }
    if (b.x > 110) {
      sfx.whistle();
      this.endPlay(0.5, () => m.banner('BALÓN MUERTO', 'Saque de 22 rival', 1.2, '#FFFFFF', () => m.oppBall(78, 'dropout', true)));
      return;
    }
    if (b.x < -10) { this.endPlay(0.5, () => m.scrum(5, b.y, false)); return; }

    // Recogida
    this.gatherT -= dt;
    if (this.gatherT > 0) return;
    this.gatherT = 0.1;
    if (b.z > 2.6) return;
    const cands = m.all.filter((e) => e.canAct && (e.team === 1 || e.offsideHold <= 0) && Math.hypot(e.x - b.x, e.y - b.y) < 1.15)
      .sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
    const e = cands[0];
    if (!e && this.looseT > 7) {
      const n = m.all.filter((x) => x.canAct).sort((a, c) => a.dist(b.x, b.y) - c.dist(b.x, b.y))[0];
      if (n) { n.x = b.x; n.y = b.y; }
      return;
    }
    if (!e) return;
    const air = b.z > 0.4;
    const p0 = air ? 0.5 + e.attr.catching * 0.045 : 0.45 + e.attr.catching * 0.04;
    const p = 1 - (1 - Math.min(0.98, p0)) * m.wfx.drop; // lluvia/nieve: más fallos
    if (rng.chance(p)) {
      if (e.team === 0) {
        if (b.x >= 100) { this.setCarrier(e); this.scoreTry(e); return; }
        this.setCarrier(e);
        this.kickLand = null;
        this.bx = e.x; this.by = e.y;
        const sorted = m.user.filter((o) => o !== e).sort((a, c) => a.dist(e.x, e.y) - c.dist(e.x, e.y));
        sorted.forEach((o, i) => { o.offX = -(2.5 + (i % 5) * 1.4); o.offY = clamp(o.y - e.y, -30, 30); o.offsideHold = 0; });
        m.float('¡RECOGIDA!', e.x, e.y, '#7CFC6A');
        sfx.good();
      } else {
        b.state = 'held'; b.holder = e;
        if (b.x >= 100) {
          sfx.whistle();
          this.endPlay(0.6, () => m.banner('BALÓN POSADO', 'Saque de 22 rival', 1.2, '#FFFFFF', () => m.oppBall(78, 'dropout', true)));
        } else {
          m.stats.turnoversLost++;
          this.endPlay(0.4, () => m.oppBall(b.x, 'kickcatch'));
        }
      }
    } else if (air && rng.chance(0.45)) {
      sfx.whistle();
      b.vx = (e.team === 0 ? 1 : -1) * 2; b.vz = 1;
      m.float('¡AVANT!', e.x, e.y, '#FF5252');
      if (e.team === 0) { m.log.handling++; const n = shortName(e.p); m.log.dropsBy[n] = (m.log.dropsBy[n] || 0) + 1; }
      if (e.team === 0) this.endPlay(0.6, () => m.scrum(b.x, b.y, false));
      else { m.say('¡Toma ya! ¡Avant suyo!'); this.endPlay(0.6, () => m.scrum(b.x, b.y, true)); }
    } else {
      b.vx = rng.range(-3, 3); b.vy = rng.range(-3, 3); b.vz = rng.range(0.5, 2); b.state = 'loose';
    }
  }

  // ------------------------------------------------------------------ eventos
  private scoreTry(c: Ent) {
    const m = this.m;
    this.loseCarrier();
    const x = c.x, y = c.y;
    c.vx = 0; c.vy = 0;
    this.sub = 'dead';
    this.deadT = 99;
    m.ball.holder = c; m.ball.state = 'held';
    m.userTry(c, x, y);
  }

  private touchOut(x: number, side: 'top' | 'bottom', userThrow: boolean) {
    const m = this.m;
    sfx.whistle();
    this.loseCarrier();
    m.flagUp = 2;
    this.endPlay(0.5, () => m.banner('¡EN TOUCH!', 'Saque de lateral rival', 1.1, '#FFFFFF', () => m.lineout(x, side, userThrow)));
  }

  private dodge(dir: number) {
    if (this.dodgeCd > 0 || !this.carrier) return;
    this.dodgeDir = dir;
    this.dodgeT = 0.22;
    this.evadeT = 0.38;
    this.dodgeCd = 0.75;
    sfx.dodge();
  }

  // ------------------------------------------------------------------ input
  private screenOf(e: Ent) { return this.m.toScreen(e.x, e.y); }

  private pickTeammate(x: number, y: number): Ent | null {
    let best: Ent | null = null, bd = 18;
    for (const e of this.m.user) {
      if (e === this.carrier || !e.canAct) continue;
      const s = this.screenOf(e);
      const d = Math.hypot(s.sx - x, s.sy - e.sprite.h / 2 - y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  pointerDown(x: number, y: number) {
    if (this.sub === 'live' && !this.kickAim && this.carrier && this.m.ball.holder === this.carrier) {
      for (const [btn, side] of [[this.passL, -1], [this.passR, 1]] as const) {
        if (hit(btn, x, y)) {
          const t = this.bestOption(side);
          if (t) this.pass(t); else sfx.bad();
          return;
        }
      }
    }
    if (hit(this.kickBtn, x, y)) {
      if (this.sub === 'live' && this.carrier && this.m.ball.holder === this.carrier) {
        this.kickAim = !this.kickAim;
        this.m.timeScale = this.kickAim ? 0.5 : 1;
        this.aim = null;
        sfx.click();
      }
      return;
    }
    if (this.sub === 'ruck' && this.ruck) { this.ruckTap(); return; }
    if (this.sub !== 'live') return;
    if (this.kickAim) { this.aiming = true; this.aim = this.m.toWorld(x, y); return; }
    const target = this.pickTeammate(x, y);
    this.drag = { x, y, ty0: this.carrier ? this.carrier.y : 35, t: performance.now(), moved: 0, flicked: false, target };
  }

  pointerMove(x: number, y: number) {
    if (this.kickAim && this.aiming) { this.aim = this.m.toWorld(x, y); return; }
    const d = this.drag;
    if (!d) return;
    const dy = y - d.y;
    d.moved = Math.max(d.moved, Math.hypot(x - d.x, dy));
    if (d.moved > 9) d.target = null;
    if (!this.carrier) return;
    const el = performance.now() - d.t;
    if (!d.flicked && el < 200 && Math.abs(dy) > 22) { d.flicked = true; this.dodge(Math.sign(dy)); }
    if (Math.abs(dy) > 3) { this.steerY = clamp(d.ty0 + (dy / PX_Y) * 1.4, -2, 72); this.release(); }
  }

  pointerUp(x: number, y: number) {
    if (this.kickAim && this.aiming && this.aim) {
      const c = this.carrier;
      if (c && this.aim.x > c.x - 2) this.executeKick(this.aim.x, this.aim.y);
      else { this.aiming = false; }
      return;
    }
    const d = this.drag;
    this.drag = null;
    this.steerY = null;
    if (d && d.target && d.moved < 10) this.pass(d.target);
    else if (d && d.moved < 10 && this.atBase) this.release(); // tocar el campo: el 9 arranca
  }

  key(code: string, down: boolean) {
    if (code === 'ArrowUp' || code === 'KeyW') { this.keys.up = down; if (down) this.release(); }
    if (code === 'ArrowDown' || code === 'KeyS') { this.keys.down = down; if (down) this.release(); }
    if (!down) return;
    if (this.sub === 'ruck' && this.ruck && (code === 'Space' || code === 'Enter')) { this.ruckTap(); return; }
    if (this.sub !== 'live') return;
    const c = this.carrier;
    if (code === 'Space' && this.atBase) { this.release(); return; }
    if (code === 'Space') this.dodge(this.keys.up ? -1 : this.keys.down ? 1 : c && c.y > 35 ? -1 : 1);
    if (code === 'ArrowLeft' || code === 'KeyA') { const t = this.bestOption(-1); if (t) this.pass(t); }
    if (code === 'ArrowRight' || code === 'KeyD') { const t = this.bestOption(1); if (t) this.pass(t); }
    if (code === 'KeyK') {
      if (!c) return;
      if (!this.kickAim) { this.kickAim = true; this.m.timeScale = 0.5; this.aim = { x: c.x + 30, y: c.y }; }
      else if (this.aim) this.executeKick(this.aim.x, this.aim.y);
    }
  }

  /** Toque en el ruck: empuja el pulso a nuestro favor (cuenta mientras el jugador está en el suelo). */
  private ruckTap() {
    const r = this.ruck!;
    r.taps++;
    r.power = Math.min(1, r.power + 0.045);
    r.boost = Math.min(0.7, r.boost + 0.08);
    r.flash = 1;
    sfx.beat();
  }

  /** Mejor opción de pase legal en un lado (-1 = izquierda del portador, y menor). */
  bestOption(side: -1 | 1): Ent | null {
    const c = this.carrier;
    if (!c) return null;
    // primer compañero a ese lado: el más próximo en anchura, por detrás del balón y a distancia de pase
    let best: Ent | null = null, bd = 1e9;
    for (const e of this.m.user) {
      if (e === c || !e.canAct) continue;
      const dy = (e.y - c.y) * side;
      if (dy < 1.5 || e.x > c.x + 0.25) continue;
      const d = Math.hypot(e.x - c.x, e.y - c.y);
      if (d > 26) continue;
      const score = dy + Math.max(0, c.x - e.x) * 0.5;
      if (score < bd) { bd = score; best = e; }
    }
    return best;
  }

  // ------------------------------------------------------------------ render
  renderUnder(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const c = this.carrier;
    if (c && m.ball.holder === c && this.sub === 'live') {
      const s = this.screenOf(c);
      const pulse = 4 + Math.round((Math.sin(m.t * 8) + 1) * 1.2);
      ellipse(ctx, s.sx, s.sy, pulse + 1, 2, 'rgba(79,195,247,0.45)');
      ellipse(ctx, s.sx, s.sy, pulse - 1, 1, 'rgba(79,195,247,0.8)');
      // Flecha punteada verde de trayectoria de carrera
      const ahead = m.toScreen(c.x + c.vx * 1.1, c.y + c.vy * 1.1);
      dotted(ctx, s.sx + 3, s.sy, ahead.sx, ahead.sy, '#7CFC6A', 3, m.t * 10);
      ctx.fillStyle = '#7CFC6A';
      ctx.fillRect(Math.round(ahead.sx) - 1, Math.round(ahead.sy) - 1, 3, 3);
      // Líneas guía de pase (opciones legales a cada lado)
      if (!this.kickAim) for (const side of [-1, 1] as const) {
        const t = this.bestOption(side);
        if (!t) continue;
        const ts = this.screenOf(t);
        dotted(ctx, s.sx, s.sy - 8, ts.sx, ts.sy - 8, 'rgba(255,255,255,0.75)', 4);
        ellipse(ctx, ts.sx, ts.sy, 4, 1, 'rgba(255,255,255,0.5)');
      }
    }
  }

  renderOver(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    const c = this.carrier;
    if (this.kickAim && c) {
      const a = this.aim;
      if (a) {
        const k = c.attr.kicking;
        const maxD = 22 + k * 4.4;
        let dx = a.x - c.x, dy = a.y - c.y;
        const d = Math.hypot(dx, dy);
        if (d > maxD) { dx *= maxD / d; dy *= maxD / d; }
        const tx = c.x + dx, ty = c.y + dy;
        const T = 1.0 + Math.hypot(dx, dy) / 26;
        let px = 0, py = 0;
        for (let i = 0; i <= 20; i++) {
          const t = (i / 20) * T;
          const x = c.x + (dx * t) / T, y = c.y + (dy * t) / T;
          const z = 0.5 + ((G * T) / 2) * t - 0.5 * G * t * t;
          const s = m.toScreen(x, y, Math.max(0, z));
          if (i > 0 && i % 2 === 0) { ctx.fillStyle = '#FFD54F'; ctx.fillRect(Math.round(s.sx), Math.round(s.sy), 2, 2); }
          px = s.sx; py = s.sy;
        }
        const ts = m.toScreen(tx, ty);
        ctx.strokeStyle = '#FFD54F';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(ts.sx) - 4.5, Math.round(ts.sy) - 2.5, 9, 5);
        void px; void py;
      }
    }
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    if (this.sub === 'live' && this.carrier && m.ball.holder === this.carrier) {
      this.kickBtn.label = this.kickAim ? 'CANCELAR' : 'PATADA';
      this.kickBtn.color = this.kickAim ? '#555' : '#1E7F43';
      drawButton(ctx, this.kickBtn);
      if (!this.kickAim) {
        for (const [btn, side] of [[this.passL, -1], [this.passR, 1]] as const) {
          const ok = !!this.bestOption(side);
          btn.color = ok ? '#3949AB' : '#3A3A44';
          drawButton(ctx, btn);
          // flecha pixel (arriba = izquierda del portador)
          ctx.fillStyle = ok ? '#FFFFFF' : '#888888';
          const ax = btn.x + 7, ay = btn.y + btn.h / 2;
          for (let i = 0; i < 4; i++) ctx.fillRect(ax - i, Math.round(ay + (side < 0 ? -2 + i : 2 - i)), i * 2 + 1, 1);
        }
      }
      if (this.kickAim) text(ctx, 'TOCA EL PUNTO DE DESTINO DE LA PATADA', VIEW_W / 2, 236, '#FFD54F', 'center');
    }
    if (this.sub === 'ruck' && this.ruck) {
      const r = this.ruck;
      const W = 200, x0 = Math.round(VIEW_W / 2 - W / 2), y0 = 222;
      ctx.fillStyle = 'rgba(5,5,5,0.85)';
      ctx.fillRect(x0 - 6, y0 - 14, W + 12, 40);
      textOutline(ctx, r.flash > 0.5 ? '¡EMPUJA!' : '¡TOCA RÁPIDO PARA GANAR EL RUCK!', VIEW_W / 2, y0 - 12, r.flash > 0.5 ? '#7CFC6A' : '#FFD54F', '#000', 'center', false);
      // pulso: verde (nuestro) contra rojo (suyo)
      const split = Math.round(W * r.power);
      ctx.fillStyle = '#1E7F43'; ctx.fillRect(x0, y0, split, 10);
      ctx.fillStyle = '#C62828'; ctx.fillRect(x0 + split, y0, W - split, 10);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x0 + W / 2, y0 - 2, 1, 14);
      ctx.fillStyle = '#FFD54F'; ctx.fillRect(x0 + split - 1, y0 - 3, 3, 16);
      text(ctx, this.m.cfg.userTeam.teamId, x0 - 2, y0 + 1, '#FFFFFF', 'right');
      text(ctx, this.m.cfg.oppTeam.teamId, x0 + W + 3, y0 + 1, '#FFFFFF');
      bar(ctx, x0, y0 + 14, W, 3, 1 - r.t / RUCK_T, '#FFD54F');
    }
    if (this.atBase && this.sub === 'live') {
      text(ctx, 'TOCA A UN COMPAÑERO PARA PASAR O ARRASTRA PARA SALIR', VIEW_W / 2, 30, '#FFD54F', 'center');
      bar(ctx, VIEW_W / 2 - 40, 42, 80, 2, 1 - this.baseT / 2.2, '#FFD54F');
    }
    if (this.hintT > 0 && this.sub === 'live') {
      const a = Math.min(1, this.hintT);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(8, 204, 300, 44);
      text(ctx, 'ARRASTRA ARRIBA/ABAJO: CORRER EN DIAGONAL', 12, 207, '#FFFFFF');
      text(ctx, 'DESLIZA RÁPIDO: FINTA · TOCA COMPAÑERO: PASE', 12, 217, '#FFFFFF');
      text(ctx, 'BOTONES IZQ/DCHA: PASE AL PRIMERO DE ESE LADO', 12, 227, '#FFFFFF');
      text(ctx, 'BOTÓN PATADA + TOCA EL DESTINO', 12, 237, '#FFFFFF');
      ctx.globalAlpha = 1;
    }
    void HUD_H;
  }
}
