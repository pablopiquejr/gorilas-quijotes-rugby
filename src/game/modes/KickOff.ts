import type { Match, Mode } from '../Match';
import type { Ent } from '../entities';
import { G, PLAY_H, VIEW_W, WORLD_H } from '../constants';
import { clamp } from '../rng';
import { sfx } from '../audio';
import { dotted, ellipse, text, textOutline } from '../render/draw';
import { displayName } from '../../data/positions';

/**
 * Saque de centro (y de 22) de verdad: el apertura patea, los suyos persiguen, el otro equipo
 * se coloca para recibir y el juego sigue sin pausa desde donde se recoge el balón.
 * Si sacamos nosotros, se toca dónde queremos que caiga (mínimo 10 m).
 */
export class KickOff implements Mode {
  name = 'KICKOFF';
  showField = true;
  m: Match;
  /** Equipo que patea. */
  team: 0 | 1;
  x0: number;
  kind: 'kickoff' | 'dropout';
  /** Sentido de la patada (+1 hacia x creciente). */
  dir: 1 | -1;
  state: 'wait' | 'flight' | 'done' = 'wait';
  t = 0;
  kicker: Ent;
  aim: { x: number; y: number } | null = null;
  aimId: number | null = null;
  land = { x: 0, y: 0 };
  /** Jugador del equipo que recibe que va a por el balón. */
  receiver: Ent | null = null;
  gatherT = 0;

  constructor(m: Match, team: 0 | 1, x0: number, kind: 'kickoff' | 'dropout') {
    this.m = m; this.team = team; this.x0 = x0; this.kind = kind;
    this.dir = team === 0 ? 1 : -1;
    const d = this.dir;
    const kickers = (team === 0 ? m.user : m.opp).filter((e) => e.state !== 'out');
    const recv = (team === 0 ? m.opp : m.user).filter((e) => e.state !== 'out');
    this.kicker = kickers.find((e) => e.pos === 10 && e.canAct) || [...kickers].sort((a, b) => b.attr.kicking - a.attr.kicking)[0];
    // los que patean, en línea por detrás del balón y a todo lo ancho
    const line = kickers.filter((e) => e !== this.kicker).sort((a, b) => a.pos - b.pos);
    line.forEach((e, i) => { e.tx = x0 - d * (1.4 + (i % 2) * 0.8); e.ty = clamp(5 + i * (60 / Math.max(1, line.length - 1)), 4, 66); });
    this.kicker.tx = x0 - d * 2.4; this.kicker.ty = 35;
    // los que reciben: delanteros a 10-15 m en dos grupos, medios y centros detrás, zaguero y alas al fondo
    const spots: Record<number, [number, number]> = {
      1: [11, 21], 2: [12, 26], 3: [11, 31], 4: [14, 24], 5: [14, 46], 6: [12, 39], 7: [12, 49], 8: [15, 35],
      9: [19, 33], 10: [23, 41], 12: [26, 23], 13: [26, 50], 11: [33, 11], 14: [33, 59], 15: [37, 35],
    };
    for (const e of recv) { const s = spots[e.pos] || [20, 35]; e.tx = clamp(x0 + d * s[0], 2, 98); e.ty = s[1]; }
    const b = m.ball;
    b.holder = null; b.state = 'dead'; b.x = x0; b.y = 35; b.z = 0; b.vx = b.vy = b.vz = 0; b.pass = null;
    m.lastSide = undefined;
    for (const e of m.all) { if (e.state === 'cheer' || e.state === 'bound') e.state = 'run'; e.offsideHold = 0; e.runM = 0; }
  }

  get clockRunning() { return this.state === 'flight'; }

  focus() {
    const b = this.m.ball;
    if (this.state === 'wait') return { x: this.x0 + this.dir * 12, y: 35, lead: 0 };
    return { x: b.x, y: b.y, lead: 0 };
  }

  /** Saque de centro: la cámara se aleja para que se vea el campo de banda a banda (vuelve al recogerla). */
  viewK() { return this.kind === 'kickoff' && this.state !== 'done' ? PLAY_H / WORLD_H : 1; }

  hudRight() { return this.kind === 'kickoff' ? 'SAQUE DE CENTRO' : 'SAQUE DE 22'; }

  /**
   * Lo que da su pierna: el saque de centro, alto para disputarlo, se queda en su campo (con 7-8 de patada, entre su 22 y
   * medio campo: unos 28-30 m, algo pasada la mitad de su campo); el de 22, más largo.
   */
  private get maxD() { const k = this.kicker.attr.kicking; return this.kind === 'kickoff' ? 14 + k * 2 : 24 + k * 3.6; }

  /** Punto de caída permitido: hacia delante, entre 10 m y lo que dé su pierna, dentro del campo. */
  private clampAim(x: number, y: number) {
    const d = this.dir;
    const fwd = clamp(d * (x - this.x0), 10, this.maxD);
    return { x: this.x0 + d * fwd, y: clamp(y, 4, 66) };
  }

  update(dt: number) {
    const m = this.m;
    this.t += dt;
    if (this.state === 'wait') {
      for (const e of m.all) if (e.canAct) e.moveTo(e.tx, e.ty, e.maxSpeed * 0.8, dt);
      if (this.team === 1 && this.t > 0.9) this.aiKick();
      else if (this.team === 0 && this.t > 9) { const a = this.aim || { x: this.x0 + 32, y: 35 }; this.kickTo(a.x, a.y); }
    } else if (this.state === 'flight') {
      this.moveTeams(dt);
      this.updateBall(dt);
    }
    for (const e of m.all) e.integrate(dt);
  }

  private aiKick() {
    const rng = this.m.rng;
    const d = this.dir;
    // corta para disputarla o larga al fondo
    if (this.kind === 'kickoff' && rng.chance(0.45)) this.kickTo(this.x0 + d * rng.range(11, 15), rng.chance(0.5) ? rng.range(14, 24) : rng.range(46, 56));
    else this.kickTo(this.x0 + d * rng.range(28, this.kind === 'dropout' ? 46 : 40), rng.range(16, 54));
  }

  private kickTo(tx: number, ty: number) {
    if (this.state !== 'wait') return;
    const m = this.m;
    const rng = m.rng;
    const a = this.clampAim(tx, ty);
    const k = this.kicker.attr.kicking;
    const dx = a.x - this.x0, dy = a.y - 35;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx) + rng.normal(0, 0.04 + (10 - k) * 0.006);
    const d2 = Math.max(6, dist + rng.normal(0, 1.5 + (10 - k) * 0.35));
    const T = 1.6 + d2 / 30; // patada alta para que se pueda disputar
    const b = m.ball;
    this.kicker.x = this.x0 - this.dir * 0.6; this.kicker.y = 35.3;
    b.state = 'air'; b.holder = null;
    b.x = this.x0; b.y = 35; b.z = 0.3;
    b.vx = (Math.cos(ang) * d2) / T; b.vy = (Math.sin(ang) * d2) / T; b.vz = (G * T) / 2 - 0.3 / T;
    b.bounces = 0; b.airTime = 0; b.kickedBy = this.kicker; b.crossedPosts = false;
    this.land = { x: this.x0 + Math.cos(ang) * d2, y: 35 + Math.sin(ang) * d2 };
    const recv = (this.team === 0 ? m.opp : m.user).filter((e) => e.canAct);
    const L = this.land;
    this.receiver = recv.sort((p, q) => p.dist(L.x, L.y) / p.maxSpeed - q.dist(L.x, L.y) / q.maxSpeed)[0] || null;
    this.state = 'flight';
    this.aim = null;
    sfx.kick();
  }

  private moveTeams(dt: number) {
    const m = this.m;
    const b = m.ball;
    const L = b.bounces > 0 ? { x: b.x, y: b.y } : this.land;
    const d = this.dir;
    const kickers = this.team === 0 ? m.user : m.opp;
    const recv = this.team === 0 ? m.opp : m.user;
    // los que patean persiguen: los más cercanos a por el balón, el resto en línea cerrando
    const near = kickers.filter((e) => e.canAct).sort((p, q) => p.dist(L.x, L.y) - q.dist(L.x, L.y));
    near.forEach((e, i) => {
      if (i < 3) e.moveTo(L.x, L.y, e.maxSpeed, dt);
      else e.moveTo(L.x - d * 3, e.y + (L.y - e.y) * 0.35, e.maxSpeed * 0.9, dt);
    });
    // los que reciben: el receptor va a la caída y el resto hace bolsa detrás de él
    for (const e of recv) {
      if (!e.canAct) continue;
      if (e === this.receiver || (b.bounces > 0 && e.dist(L.x, L.y) < 8)) e.moveTo(L.x, L.y, e.maxSpeed, dt);
      else e.moveTo(clamp(L.x + d * (4 + (e.pos % 4)), -5, 105), e.ty * 0.6 + L.y * 0.4, e.maxSpeed * 0.75, dt);
    }
  }

  private updateBall(dt: number) {
    const m = this.m;
    const b = m.ball;
    const rng = m.rng;
    b.airTime += dt;
    b.vz -= G * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      if (b.bounces === 0 && this.dir * (b.x - this.x0) < 10) { this.notTen(); return; }
      if (b.vz < -1.4) {
        b.bounces++;
        const h = Math.hypot(b.vx, b.vy);
        const ang = Math.atan2(b.vy, b.vx) + rng.normal(0, 0.6);
        const nh = h * rng.range(0.25, 0.6);
        b.vx = Math.cos(ang) * nh; b.vy = Math.sin(ang) * nh; b.vz = -b.vz * rng.range(0.2, 0.55);
        b.state = 'loose';
        sfx.beat();
      } else {
        b.vz = 0;
        const h = Math.hypot(b.vx, b.vy);
        if (h > 0) { const nh = Math.max(0, h - 3.2 * dt); b.vx *= nh / h; b.vy *= nh / h; }
        b.state = 'loose';
      }
    }
    const recvUser = this.team === 1;
    if (b.y < 0 || b.y > 70) {
      this.state = 'done';
      sfx.whistle();
      const side = b.y < 35 ? 'top' : 'bottom';
      if (b.bounces === 0) {
        m.banner('¡DIRECTA FUERA!', 'Melé en el centro para el que recibe', 1.3, '#FFFFFF', () => m.scrum(this.x0, 35, recvUser));
      } else {
        m.banner('TOUCH', recvUser ? 'Saque de lateral nuestro' : 'Saque de lateral rival', 1.1, '#FFFFFF', () => m.lineout(clamp(b.x, 5, 95), side, recvUser));
      }
      return;
    }
    if (b.x > 100 || b.x < 0) {
      this.state = 'done';
      sfx.whistle();
      m.banner('BALÓN MUERTO', 'Melé en el centro para el que recibe', 1.3, '#FFFFFF', () => m.scrum(50, 35, recvUser));
      return;
    }
    // Recogida: nadie la toca al salir del pie; en el aire solo cuando ya baja
    this.gatherT -= dt;
    if (this.gatherT > 0) return;
    this.gatherT = 0.08;
    if (b.z > 2.6 || (b.bounces === 0 && (b.airTime < 0.6 || b.vz > 0))) return;
    const cands = m.all.filter((e) => e.canAct && (e !== this.kicker || b.bounces > 0) && Math.hypot(e.x - b.x, e.y - b.y) < 1.25)
      .sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y));
    if (!cands.length) return;
    // si llegan de los dos equipos, el que recibe tiene prioridad (salta de cara al balón)
    const e = cands.find((c) => c.team !== this.team) || cands[0];
    const air = b.z > 0.4;
    const recvSide = e.team !== this.team;
    const contested = cands.some((c) => c.team !== e.team);
    const p0 = air ? (recvSide ? 0.66 + e.attr.catching * 0.03 - (contested ? 0.12 : 0) : 0.28 + e.attr.catching * 0.03) : 0.55 + e.attr.catching * 0.04;
    const p = 1 - (1 - Math.min(0.97, p0)) * m.wfx.drop;
    if (rng.chance(p)) { this.possession(e); return; }
    if (air && rng.chance(0.3)) {
      this.state = 'done';
      sfx.whistle();
      m.float('¡AVANT!', e.x, e.y, '#FF5252');
      if (e.team === 0) { m.log.handling++; }
      m.banner('AVANT', `Se le cae a ${displayName(e.p)} · melé para ${e.team === 0 ? m.cfg.oppTeam.teamId : m.cfg.userTeam.teamId}`, 1.4, e.team === 0 ? '#FF7043' : '#7CFC6A',
        () => m.scrum(clamp(b.x, 5, 95), b.y, e.team === 1));
      return;
    }
    b.vx = rng.range(-3, 3); b.vy = rng.range(-3, 3); b.vz = rng.range(0.6, 2); b.state = 'loose';
  }

  private notTen() {
    const m = this.m;
    this.state = 'done';
    sfx.whistle();
    const recvUser = this.team === 1;
    m.banner('NO LLEGA A 10 METROS', 'Melé en el centro para el que recibe', 1.4, '#FFFFFF', () => m.scrum(this.x0, 35, recvUser));
  }

  private possession(e: Ent) {
    const m = this.m;
    this.state = 'done';
    const ours = e.team === 0;
    const kept = e.team === this.team;
    m.float(kept ? '¡RECUPERADA!' : '¡RECOGIDA!', e.x, e.y, ours ? '#7CFC6A' : '#FF7043');
    if (ours) {
      sfx.good();
      if (kept) m.say('¡Eso es! ¡A por ellos, que es nuestra!');
      m.userBall(e.x, e.y, 'restart', false, { continuous: true, carrier: e });
    } else {
      if (kept) { sfx.bad(); m.stats.turnoversLost++; }
      m.oppBall(e.x, kept ? 'turnover' : 'restart', false, { continuous: true, y: e.y, carrier: e });
    }
  }

  // ------------------------------------------------------------------ input
  pointerDown(x: number, y: number, id = 0) {
    if (this.state !== 'wait' || this.team !== 0) return;
    const w = this.m.toWorld(x, y);
    this.aim = this.clampAim(w.x, w.y);
    this.aimId = id;
  }
  pointerMove(x: number, y: number, id = 0) {
    if (this.state !== 'wait' || this.team !== 0 || id !== this.aimId) return;
    const w = this.m.toWorld(x, y);
    this.aim = this.clampAim(w.x, w.y);
  }
  pointerUp(_x: number, _y: number, id = 0) {
    if (this.state !== 'wait' || this.team !== 0 || id !== this.aimId || !this.aim) return;
    this.aimId = null;
    this.kickTo(this.aim.x, this.aim.y);
  }
  key(code: string, down: boolean) {
    if (!down || this.state !== 'wait' || this.team !== 0) return;
    if (code === 'Space' || code === 'Enter') this.kickTo(this.x0 + 30, 35);
  }

  // ------------------------------------------------------------------ render
  renderUnder(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    if (this.state === 'wait' && this.team === 0) {
      // línea de 10 m y punto de caída elegido
      const a = m.toScreen(this.x0 + this.dir * 10, 2), b = m.toScreen(this.x0 + this.dir * 10, 68);
      dotted(ctx, a.sx, a.sy, b.sx, b.sy, 'rgba(255,213,79,0.8)', 4);
      if (this.aim) {
        const s = m.toScreen(this.aim.x, this.aim.y);
        ellipse(ctx, s.sx, s.sy, 6, 2, 'rgba(255,213,79,0.85)');
        const k = m.toScreen(this.x0, 35);
        dotted(ctx, k.sx, k.sy - 2, s.sx, s.sy, '#FFD54F', 3);
      }
    }
    if (this.state === 'flight' && m.ball.bounces === 0) {
      const s = m.toScreen(this.land.x, this.land.y);
      const pulse = 5 + Math.round((Math.sin(m.t * 8) + 1) * 1.5);
      ellipse(ctx, s.sx, s.sy, pulse, 2, 'rgba(255,213,79,0.55)');
    }
  }

  renderOverlay(ctx: CanvasRenderingContext2D) {
    const m = this.m;
    if (this.state === 'wait') {
      if (this.team === 0) {
        textOutline(ctx, this.aim ? 'SUELTA PARA PATEAR' : 'TOCA DONDE QUIERES QUE CAIGA', VIEW_W / 2, 40, '#FFD54F');
        text(ctx, `${displayName(this.kicker.p)} · mínimo 10 m · máximo ${Math.round(this.maxD)} m`, VIEW_W / 2, 60, '#FFFFFF', 'center');
      } else {
        text(ctx, `SACA ${m.cfg.oppTeam.teamId}...`, VIEW_W / 2, 40, '#FFFFFF', 'center');
      }
    } else if (this.state === 'flight' && this.receiver && this.team === 1) {
      text(ctx, `RECIBE ${displayName(this.receiver.p).toUpperCase()}`, VIEW_W / 2, 40, '#7CFC6A', 'center');
    }
  }
}
