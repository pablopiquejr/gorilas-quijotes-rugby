import type { Match, Mode, OppBallOpts } from '../Match';
import { Ent, formation } from '../entities';
import { VIEW_W } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { drawButton, hit, panel, text, textOutline, type Button } from '../render/draw';
import { displayName, shortName } from '../../data/positions';

interface Qte { r: number; t: number; tackler: Ent; window: number; source: 'break' | 'routine' | 'cover'; done: boolean; result?: 'perfect' | 'good' | 'miss' }

/**
 * Ataque rival: se simula por fases (estilo Retro Bowl) con animación sobre el campo
 * y un minijuego de placaje por tiempo que puede provocar una recuperación.
 */
export class OppDrive implements Mode {
  name = 'OPP_DRIVE';
  clockRunning = false;
  showField = true;
  m: Match;
  x: number; y: number;
  phase = 0;
  stepT = 2.0;
  log: string[] = [];
  fast = false;
  runner: Ent | null = null;
  runFrom = { x: 0, y: 0 }; runTo = { x: 0, y: 0 }; runT = 1; runDur = 0.7;
  qte: Qte | null = null;
  qteCount = 0;
  ended = false;
  fastBtn: Button = { id: 'fast', x: VIEW_W - 58, y: 230, w: 50, h: 22, label: '>> x3', color: '#37474F' };
  tla: string;
  /** Defensor que hace el placaje al final de cada carrera (nadie cae placado por la nada). */
  runTackler: Ent | null = null;
  /** Primer portador cuando se viene de una recogida (sin pase mágico al 9). */
  firstRunner: Ent | null = null;
  /** Tutorial: solo fases con placaje a tocar (sin robos, golpes ni patadas al azar). */
  drill = false;

  constructor(m: Match, x: number, reason: string, opts: OppBallOpts = {}) {
    this.m = m;
    this.x = clamp(x, 3, 97);
    this.y = opts.y !== undefined ? clamp(opts.y, 4, 66) : clamp(35 + m.rng.range(-20, 20), 8, 62);
    this.tla = m.cfg.oppTeam.teamId;
    const intro: Record<string, string> = {
      restart: `${this.tla} recibe el saque`, turnover: `${this.tla} recupera el balón`, intercept: `¡${this.tla} intercepta y contraataca!`,
      kickcatch: `${this.tla} recoge la patada`, penalty: `Golpe para ${this.tla}`, dropout: `Saque de 22 de ${this.tla}`,
      scrum: `${this.tla} gana la melé`, lineout: `${this.tla} gana la touch`,
    };
    this.log.push(intro[reason] || `Ataca ${this.tla}`);
    if (reason === 'intercept') this.x = clamp(this.x - m.rng.range(10, 30), 1, 97);
    this.place();
    m.ball.state = 'held';
    if (opts.carrier && opts.carrier.canAct) { m.ball.holder = opts.carrier; this.firstRunner = opts.carrier; this.stepT = 0.5; }
    if (!opts.continuous) m.snapCamera();
    for (const e of m.all) if (e.state === 'cheer') e.state = 'run';
    if (reason === 'penalty') this.stepT = 0.6;
    else if (opts.continuous && !opts.carrier) this.stepT = 1.0;
  }

  get L() { return this.m.oppLevel; }

  focus() { return { x: this.m.ball.x, y: this.m.ball.y, lead: -70 }; }
  hudRight() { return `DEFENSA | ${this.tla} A ${Math.round(this.x)}M`; }

  private place() {
    const m = this.m;
    const f = formation(m.opp, m.user, this.x, this.y, -1, 'ruck');
    for (const [e, t] of f.targets) { e.tx = t.x; e.ty = t.y; }
    const nine = m.opp.find((e) => e.pos === 9)!;
    m.ball.holder = nine;
  }

  update(dt: number) {
    const m = this.m;
    const sp = this.fast ? 3 : 1;
    for (const e of m.all) {
      if (e === this.runner && this.runT < 1) continue;
      if (e.canAct && e !== this.qte?.tackler) e.moveTo(e.tx, e.ty, e.maxSpeed * 0.9, dt * sp);
      e.integrate(dt * sp);
    }
    if (this.runner && this.runT < 1) {
      this.runT = Math.min(1, this.runT + (dt * sp) / this.runDur);
      const r = this.runner;
      r.x = this.runFrom.x + (this.runTo.x - this.runFrom.x) * this.runT;
      r.y = this.runFrom.y + (this.runTo.y - this.runFrom.y) * this.runT;
      r.vx = (this.runTo.x - this.runFrom.x) / this.runDur; r.vy = 0;
      r.facing = -1;
      r.anim += dt * sp * 8;
      m.ball.holder = r;
      if (this.runT >= 1) {
        r.vx = 0;
        const t2 = this.runTackler;
        // solo cae si hay un defensor encima (el que le placa cae con él)
        if (t2 && t2.canAct && t2.dist(r.x, r.y) < 2.6) {
          r.state = 'down'; r.timer = 0.6;
          t2.state = 'down'; t2.timer = 0.8; t2.x = r.x - 0.7; t2.y = r.y;
          sfx.tackle();
        }
        // sin nadie que llegue: no cae solo; se para y se juega la fase siguiente desde ahí
        this.runTackler = null;
        if (!this.qte) this.place();
      }
    }
    // el placador corre de verdad hacia el corredor
    const tk = this.qte?.tackler;
    if (tk && this.runner && tk.canAct) { tk.moveTo(this.runner.x - 0.6, this.runner.y, tk.maxSpeed * 1.15, dt * sp); }
    // placaje normal: el defensor elegido llega al punto final de la carrera a la vez que el corredor
    const rt = this.runTackler;
    if (rt && rt.canAct && this.runner && this.runT < 1 && !this.qte) {
      const left = Math.max(0.05, (1 - this.runT) * this.runDur);
      const tx = this.runTo.x - 0.7, ty = this.runTo.y;
      const need = rt.dist(tx, ty) / left;
      rt.moveTo(tx, ty, clamp(need, rt.maxSpeed * 0.6, rt.maxSpeed * 1.7), dt * sp, 30);
    }
    m.ball.follow();
    if (this.qte) { this.updateQte(dt); return; }
    if (this.ended) { this.tickPending(dt); return; }
    this.stepT -= dt * sp;
    if (this.stepT <= 0) this.step();
  }

  private push(s: string) { this.log.push(s); if (this.log.length > 3) this.log.shift(); }

  private pickRunner(): Ent {
    const rng = this.m.rng;
    if (this.firstRunner && this.firstRunner.canAct) { const f = this.firstRunner; this.firstRunner = null; return f; }
    this.firstRunner = null;
    // sólo jugadores cerca del balón (nadie aparece de la nada)
    const pool = this.m.opp.filter((e) => e.canAct && e.pos !== 9).sort((a, b) => a.dist(this.x, this.y) - b.dist(this.x, this.y)).slice(0, 6);
    const fw = pool.filter((e) => e.pos <= 8), bk = pool.filter((e) => e.pos > 9);
    return (rng.chance(0.55) && fw.length ? rng.pick(fw) : rng.pick(bk.length ? bk : pool));
  }

  private animateGain(gain: number, tackle = true, keepRunner = false) {
    const r = keepRunner && this.runner && this.runner.canAct ? this.runner : this.pickRunner();
    this.runner = r;
    // sale desde donde está (recibe el pase del 9), no desde el punto del balón
    this.runFrom = { x: r.x, y: r.y };
    this.x = clamp(this.x - gain, -2, 99);
    this.y = clamp(r.y + this.m.rng.normal(0, 4), 6, 64);
    this.runTo = { x: this.x, y: this.y };
    this.runT = 0;
    this.runDur = clamp(Math.hypot(this.runTo.x - r.x, this.runTo.y - r.y) / 6.5, 0.6, 2.4);
    // el defensor que antes puede llegar al final de la carrera es quien le placa
    const to = this.runTo;
    // (si se ha escapado, el que le persigue tiene que llegar desde atrás)
    const tk = this.m.user.filter((e) => e.canAct).sort((a, b) => a.dist(to.x, to.y) / a.maxSpeed - b.dist(to.x, to.y) / b.maxSpeed)[0] || null;
    this.runTackler = tackle || (tk && tk.dist(to.x, to.y) < tk.maxSpeed * this.runDur * 1.7) ? tk : null;
  }

  private userTackler(): Ent {
    const m = this.m;
    const near = m.user.filter((e) => e.canAct).sort((a, b) => a.dist(this.x, this.y) - b.dist(this.x, this.y)).slice(0, 3);
    return near.sort((a, b) => b.attr.tackling - a.attr.tackling)[0] || m.user[0];
  }

  private step() {
    const m = this.m;
    const rng = m.rng;
    this.phase++;
    m.phase = this.phase;
    m.clock += rng.range(24, 40);
    this.stepT = 1.9;
    const L = this.L;
    const D = m.userLevel;
    const diff = L - D;
    const x = this.x;

    if (m.halfOver && this.phase > 1) {
      this.push(`${this.tla} patea fuera: ¡tiempo cumplido!`);
      this.end(() => m.lineout(x, 'top', true));
      return;
    }

    if (this.drill) {
      this.animateGain(m.rng.range(1, 3));
      this.push(`Fase ${this.phase}`);
      if (this.x <= 0) { this.oppTry(); return; }
      this.startQte('routine');
      return;
    }

    const pTurn = clamp(0.1 - diff * 0.022, 0.05, 0.3);
    const pPenUser = 0.05;
    const pPenOpp = clamp(0.045 + diff * 0.01, 0.02, 0.09);
    const pBreak = clamp(0.08 + diff * 0.022, 0.015, 0.22);
    const pKick = x > 62 ? 0.24 : x > 40 ? 0.06 : 0;
    const pErr = clamp(0.05 - diff * 0.006, 0.02, 0.09);
    let r = rng.next();
    const tackler = this.userTackler();

    if ((r -= pTurn) < 0) {
      m.stats.turnoversWon++;
      m.stats.tacklesMade++;
      sfx.good();
      this.push(`¡Robo de ${displayName(tackler.p)}!`);
      this.end(() => m.banner('¡RECUPERACIÓN!', `${displayName(tackler.p)} roba el balón`, 1.3, '#7CFC6A', () => m.userBall(x, this.y, 'ruck', false)));
      return;
    }
    if ((r -= pPenUser) < 0) {
      sfx.whistle();
      this.push(`Golpe a favor: ${this.tla} en fuera de juego`);
      this.end(() => m.penalty(x, this.y, `Fuera de juego de ${this.tla}`));
      return;
    }
    if ((r -= pPenOpp) < 0) {
      sfx.whistle();
      if (x < 42 && L >= 3 && rng.chance(0.75)) {
        const p = clamp(0.4 + L * 0.05 - x * 0.006, 0.2, 0.92);
        this.push(`Golpe para ${this.tla}: ¡a palos!`);
        if (rng.chance(p)) {
          this.push('¡Dentro! +3');
          m.addScore(1, 3, 'pen');
          sfx.groan();
          m.say();
          this.end(() => m.banner(`GOLPE ${this.tla}`, `${m.score[0]} - ${m.score[1]}`, 1.6, '#FF7043', () => m.restart(0)));
        } else {
          this.push('¡Fallado!');
          this.end(() => m.banner('¡FALLA EL GOLPE!', 'Saque de 22', 1.3, '#7CFC6A', () => m.dropOut(0)));
        }
        return;
      }
      this.push(`Golpe para ${this.tla}: patada a touch`);
      this.animateGain(rng.range(12, 25));
      m.flagUp = 2;
      return;
    }
    if ((r -= pKick) < 0) {
      const land = clamp(x - rng.range(22, 30 + L * 2), 8, 96);
      this.push(`${this.tla} patea en largo`);
      this.x = land;
      sfx.kick();
      if (rng.chance(0.5)) {
        this.end(() => m.banner('TOUCH', 'Saque de lateral nuestro', 1.1, '#FFFFFF', () => m.lineout(land, rng.chance(0.5) ? 'top' : 'bottom', true)));
      } else {
        const catcher = m.user.find((e) => e.pos === 15) || m.user[14];
        this.push(`${displayName(catcher.p)} recibe`);
        this.end(() => m.userBall(land, clamp(35 + rng.range(-20, 20), 8, 62), 'restart', false));
      }
      return;
    }
    if ((r -= pErr) < 0) {
      sfx.whistle();
      this.push(`¡Avant de ${this.tla}!`);
      this.end(() => m.banner('¡AVANT RIVAL!', 'Melé a favor', 1.2, '#7CFC6A', () => m.scrum(x, this.y, true)));
      return;
    }
    if ((r -= pBreak) < 0 && this.qteCount < 3) {
      // Ruptura -> minijuego de placaje
      const gain = rng.range(6, 10);
      this.animateGain(gain);
      this.push(`¡Ruptura de ${shortName(this.runner!.p)}!`);
      this.startQte('break');
      return;
    }
    // Fase normal
    const gain = rng.range(-1, 2.5 + L * 0.65) - (D - 6) * 0.35;
    this.animateGain(gain);
    this.push(gain >= 0 ? `Fase ${this.phase}: +${Math.round(gain)} m` : `Fase ${this.phase}: placaje de ${shortName(tackler.p)} (${Math.round(gain)} m)`);
    if (gain < 1) m.stats.tacklesMade++;
    if (this.x <= 0) { this.oppTry(); return; }
    if (this.qteCount < 3 && rng.chance(0.18)) this.startQte('routine');
  }

  private startQte(source: 'break' | 'routine' | 'cover', who?: Ent) {
    // el defensor más cercano al punto donde acaba la carrera (o el zaguero que cubre)
    const to = this.runTo;
    const tackler = who || this.m.user.filter((e) => e.canAct).sort((a, b) => a.dist(to.x, to.y) - b.dist(to.x, to.y))[0] || this.userTackler();
    this.qteCount++;
    this.runTackler = null;
    const win = 3 + tackler.attr.tackling * 0.45;
    this.qte = { r: 48, t: 0, tackler, window: source === 'cover' ? win * 0.85 : win, source, done: false };
    this.m.timeScale = 0.35;
  }

  private updateQte(dt: number) {
    const q = this.qte!;
    if (q.done) {
      q.t += dt / this.m.timeScale;
      if (q.t > 0.9) this.finishQte();
      return;
    }
    q.r -= (dt / this.m.timeScale) * 46;
    if (q.r < 2) { q.done = true; q.result = 'miss'; q.t = 0; sfx.bad(); }
  }

  private tapQte() {
    const q = this.qte!;
    if (q.done) return;
    const d = Math.abs(q.r - 12);
    q.result = d < q.window * 0.45 ? 'perfect' : d < q.window ? 'good' : 'miss';
    q.done = true;
    q.t = 0;
    if (q.result === 'miss') sfx.bad(); else { sfx.tackle(); }
  }

  private finishQte() {
    const m = this.m;
    const q = this.qte!;
    const rng = m.rng;
    this.qte = null;
    m.timeScale = 1;
    const name = displayName(q.tackler.p);
    const runner = this.runner;
    if (q.result !== 'miss') {
      // placaje de verdad: el placador está encima del corredor y caen los dos
      if (runner) {
        if (q.source === 'cover') { this.runT = 1; this.x = clamp(runner.x, -1, 99); this.y = runner.y; }
        runner.state = 'down'; runner.timer = 0.6;
        q.tackler.x = runner.x - 0.7; q.tackler.y = runner.y;
        q.tackler.state = 'down'; q.tackler.timer = 0.8;
      }
    }
    if (q.result === 'perfect') {
      m.stats.tacklesMade++;
      if (q.source === 'break' || rng.chance(0.6)) {
        m.stats.turnoversWon++;
        this.push(`¡Placaje y robo de ${name}!`);
        sfx.good();
        this.end(() => m.banner('¡PLACAJE PERFECTO!', `${name} recupera`, 1.3, '#7CFC6A', () => m.userBall(this.x, this.y, 'ruck', false)));
        return;
      }
      this.push(`¡Placaje dominante de ${name}!`);
      this.x = clamp(this.x + 3, 1, 99);
      this.place();
    } else if (q.result === 'good') {
      m.stats.tacklesMade++;
      this.push(`Placaje de ${name}`);
      this.place();
    } else {
      m.log.tacklesMissed++;
      { const n = shortName(q.tackler.p); m.log.missedBy[n] = (m.log.missedBy[n] || 0) + 1; }
      // el que falla se va al suelo
      q.tackler.state = 'down'; q.tackler.timer = 1.0;
      const extra = q.source === 'routine' ? rng.range(5, 12) : rng.range(18, 40);
      this.push(`¡Se escapa! +${Math.round(extra)} m`);
      this.animateGain(extra, q.source === 'routine', true);
      // línea rota: sale el zaguero a placar
      const fb = m.user.find((e) => e.pos === 15 && e.canAct && e !== q.tackler);
      if (q.source !== 'routine' && fb) {
        this.push(`¡Sale ${shortName(fb.p)}, el zaguero, a cubrir!`);
        this.startQte('cover', fb);
        return;
      }
      if (this.x <= 0) { this.oppTry(); return; }
    }
    this.stepT = 0.8;
  }

  private oppTry() {
    const m = this.m;
    const rng = m.rng;
    m.addScore(1, 5, 'try');
    this.push(`¡Ensayo de ${this.tla}!`);
    sfx.whistle(); sfx.groan();
    m.celebrate(1);
    m.say(rng.chance(0.5) ? '¡Lo sabía! Siempre lo mismo' : '¿Pero quién hacía el placaje ahí?');
    const conv = rng.chance(clamp(0.35 + this.L * 0.045, 0.3, 0.85));
    if (conv) m.addScore(1, 2, 'conv');
    this.end(() => m.banner(`ENSAYO ${this.tla}`, `${conv ? 'Transformado' : 'Sin transformar'} · ${m.score[0]} - ${m.score[1]}`, 2.0, '#FF7043', () => m.restart(0)));
  }

  private end(cb: () => void) {
    this.ended = true;
    this.pending = cb;
    this.pendingT = this.fast ? 0.35 : 0.9;
  }
  pending: (() => void) | null = null;
  pendingT = 0;

  // update hook del pendiente
  private tickPending(dt: number) {
    if (!this.pending) return;
    this.pendingT -= dt;
    if (this.pendingT <= 0) { const cb = this.pending; this.pending = null; cb(); }
  }

  pointerDown(x: number, y: number) {
    if (this.qte) { this.tapQte(); return; }
    if (hit(this.fastBtn, x, y)) { this.fast = !this.fast; sfx.click(); }
  }
  key(code: string, down: boolean) {
    if (!down) return;
    if (this.qte && (code === 'Space' || code === 'Enter')) this.tapQte();
    if (code === 'KeyF') this.fast = !this.fast;
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    // Teletipo
    panel(ctx, 4, 214, 260, 38, '#FF7043');
    text(ctx, `DEFENSA · ${this.tla} ATACA`, 8, 216, '#FF7043');
    this.log.slice(-2).forEach((l, i) => text(ctx, l, 8, 226 + i * 10, '#FFFFFF'));
    this.fastBtn.label = this.fast ? '>> x3' : '>> x1';
    if (!this.qte) drawButton(ctx, this.fastBtn);
    if (this.qte) {
      const q = this.qte;
      const r = this.runner || m.opp[0];
      const s = m.toScreen(r.x, r.y);
      const cx = Math.round(s.sx), cy = Math.round(s.sy - 8);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx + 0.5, cy + 0.5, 12, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(124,252,106,0.5)';
      ctx.lineWidth = q.window;
      ctx.beginPath(); ctx.arc(cx + 0.5, cy + 0.5, 12, 0, Math.PI * 2); ctx.stroke();
      if (!q.done) {
        ctx.strokeStyle = '#FFD54F'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx + 0.5, cy + 0.5, Math.max(1, q.r), 0, Math.PI * 2); ctx.stroke();
        textOutline(ctx, '¡PLACAJE! ¡TOCA YA!', VIEW_W / 2, 40, '#FFD54F');
        text(ctx, `${displayName(q.tackler.p)} (Pla ${q.tackler.attr.tackling})`, VIEW_W / 2, 60, '#FFFFFF', 'center');
      } else {
        const lbl = q.result === 'perfect' ? '¡PERFECTO!' : q.result === 'good' ? '¡BIEN!' : '¡FALLADO!';
        textOutline(ctx, lbl, VIEW_W / 2, 40, q.result === 'miss' ? '#FF5252' : '#7CFC6A');
      }
      ctx.lineWidth = 1;
    }
  }
}
