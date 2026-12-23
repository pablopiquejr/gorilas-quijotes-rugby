import type { Match, Mode, OppBallOpts } from '../Match';
import { Ent, formation } from '../entities';
import { VIEW_W } from '../constants';
import { clamp } from '../rng';
import { crowd, sfx } from '../audio';
import { drawButton, hit, panel, text, textOutline, type Button } from '../render/draw';
import { displayName, shortName } from '../../data/positions';
import { isHouse } from '../../data/special';
import { oppPlayLabel, type OppPlay } from '../plays';

interface Qte { r: number; t: number; tackler: Ent; window: number; source: 'break' | 'routine' | 'cover'; done: boolean; result?: 'perfect' | 'good' | 'miss' }

/**
 * Ataque rival, fase a fase (estilo Retro Bowl, pero con jugadas de verdad sobre el campo):
 *  - el 9 la saca del ruck y un portador carga contra la línea;
 *  - nuestra defensa se coloca y sube sola: el placador llega al portador y los de al lado cierran;
 *  - muchos placajes se juegan con el anillo (toca cuando el amarillo llega al verde);
 *  - si se falla, el portador rompe la línea y los defensores le persiguen (el zaguero cierra el
 *    ángulo): el primero que le alcanza tiene otro anillo para placarle. Si nadie llega, ensayo.
 */
/** Probabilidad base de ataque con guion por posesión rival (rival de nuestro nivel, dificultad normal). */
const SCRIPT_BASE = 0.21;

export class OppDrive implements Mode {
  name = 'OPP_DRIVE';
  clockRunning = false;
  showField = true;
  m: Match;
  x: number; y: number;
  phase = 0;
  stepT = 2.0;
  log: string[] = [];
  /** A x3 (lo comparte todo el partido: se mantiene de un ataque rival al siguiente). */
  get fast() { return this.m.defFast; }
  set fast(v: boolean) { this.m.defFast = v; }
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
  /** Pase del 9 al portador: el balón vuela mientras el portador arranca (via: pases intermedios por la línea). */
  feed: { fx: number; fy: number; t: number; dur: number; via: Ent[] } | null = null;
  /** Jugada de la fase en curso. */
  play: OppPlay = 'carga';
  /** Anillo de placaje que sale cuando el placador llega al portador. */
  contactQte: 'break' | 'routine' | null = null;
  /** La carrera acaba en la línea de ensayo (pick and go junto a la línea). */
  tryOnArrival = false;
  /** Línea rota: el portador corre hacia la marca y los defensores le persiguen. */
  chase: { runner: Ent; t: number } | null = null;
  /** Patada rival en el aire (a touch o en largo). */
  kickAnim: { fx: number; fy: number; tx: number; ty: number; t: number; dur: number; then: () => void } | null = null;
  /** Balón suelto tras la patada larga: bota y van a por él los de los dos equipos (sigue el juego según quién lo coja). */
  loose: { t: number; miss: Map<Ent, number> } | null = null;
  /** La persecución viene de recoger la patada (no de romper la línea). */
  chaseFromKick = false;
  pending: (() => void) | null = null;
  pendingT = 0;
  /**
   * Ataque con guion: en algunas posesiones (lo decide la máquina al empezar) el rival encadena fases normales (con el
   * anillo de placaje en muchas, como siempre, pero sin robos) y acaba ensayando de forma corriente en una fase sin
   * anillo. Como en el rugby de verdad, a veces no se puede hacer nada. undefined = aún no se ha decidido (primera fase).
   */
  scripted: boolean | undefined = undefined;
  /** Guion: ya ha habido la carga parada junto a la línea antes del pick and go. */
  private lineRing = false;
  /** Guion: el nuestro que sale al paso en el hueco y se tira sin llegar (y adónde va). */
  private diver: Ent | null = null;
  private diveAt = { x: 0, y: 0 };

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
    if (opts.carrier && opts.carrier.canAct) { m.ball.holder = opts.carrier; m.ball.state = 'held'; this.firstRunner = opts.carrier; this.stepT = 0.5; }
    if (!opts.continuous) m.snapCamera();
    for (const e of m.all) if (e.state === 'cheer') e.state = 'run';
    if (reason === 'penalty') this.stepT = 0.6;
    else if (opts.continuous && !opts.carrier) this.stepT = 1.0;
  }

  get L() { return this.m.oppLevel; }
  /**
   * Cuánto aprieta el rival en ataque: según la dificultad (fácil casi no puntúa; normal disputa el partido; difícil
   * obliga a defender bien) y según lo que nos saca de media (un rival mejor puede hacer 2 o 3 ensayos).
   */
  get push2(): number {
    const dk = ({ facil: 0.5, normal: 1.15, dificil: 1.5 } as const)[this.m.cfg.settings.difficulty] ?? 1.15;
    const sup = clamp(this.L - this.m.userLevel, -3, 6);
    return dk * clamp(1 + sup * 0.12, 0.6, 1.8) * (1 + this.band * 0.02);
  }

  /** Goma elástica: ensayos (en puntos) que les llevamos de ventaja, de 0 a 3. Si vamos ganando, aprietan más. */
  get band() { return clamp((this.m.score[0] - this.m.score[1]) / 7, 0, 3); }

  /**
   * Probabilidad de ataque con guion en esta posesión, contra un rival de nuestro nivel según la dificultad; más si es
   * mejor que nosotros (mucho más si es de otra categoría), algo menos si es peor y un poco más si vamos ganando.
   */
  private get scriptChance() {
    const base = ({ facil: SCRIPT_BASE * 0.45, normal: SCRIPT_BASE, dificil: SCRIPT_BASE * 1.4 } as const)[this.m.cfg.settings.difficulty] ?? SCRIPT_BASE;
    const sup = clamp(this.L - this.m.userLevel, -4, 8);
    // de igual a igual también ensayan (el usuario es mejor jugador que la máquina): la base es la del partido igualado y
    // contra rivales mejores sube algo menos por punto, para que esos queden como estaban
    const lvl = sup >= 0 ? 1 + sup * 0.17 : Math.max(0.3, 1 + sup * 0.18);
    // nunca dos seguidas (la goma no se tiene que notar)
    if (this.m.scriptCool > 0) return 0;
    return clamp(base * lvl * (1 + this.band * 0.12) * (1 + this.m.edge), 0.01, 0.7);
  }

  focus() { return { x: this.m.ball.x, y: this.m.ball.y, lead: this.chase ? -40 : -70 }; }
  hudRight() { return this.loose ? '¡BALÓN SUELTO!' : this.chase ? (this.chaseFromKick ? '¡A POR ÉL!' : '¡LÍNEA ROTA!') : `DEFENSA | ${this.tla} A ${Math.round(this.x)}M`; }

  private place() {
    const m = this.m;
    const f = formation(m.opp, m.user, this.x, this.y, -1, 'ruck');
    for (const [e, t] of f.targets) { e.tx = t.x; e.ty = t.y; }
    // el balón queda en el suelo, en el ruck: de ahí lo saca el 9 con el pase de la fase siguiente
    const b = m.ball;
    b.holder = null; b.state = 'dead'; b.x = this.x; b.y = this.y; b.z = 0;
  }

  // ------------------------------------------------------------------ cada fotograma
  update(dt: number) {
    const m = this.m;
    // con la línea rota o el anillo en marcha no se acelera
    const sp = this.fast && !this.qte && !this.chase && !this.loose ? 3 : 1;
    const d = dt * sp;
    if (this.kickAnim) this.updateKick(d);
    else if (this.loose) this.updateLoose(d);
    else if (this.chase) this.updateChase(d);
    else this.updateRun(d);
    for (const e of m.all) e.integrate(d);
    if (!this.kickAnim && !this.feed && !this.loose) m.ball.follow();
    if (this.qte) { this.updateQte(dt); return; }
    if (this.ended) { this.tickPending(dt); return; }
    if (this.chase || this.kickAnim || this.loose) return;
    this.stepT -= d;
    // la fase siguiente no empieza hasta que acaba la carrera de esta
    if (this.stepT <= 0 && this.runT >= 1 && !this.feed) this.step();
  }

  /** Fase normal: pase del 9, carrera del portador, la línea sube y el placador llega. */
  private updateRun(d: number) {
    const m = this.m;
    const r = this.runner;
    const running = !!r && this.runT < 1;
    const rt = this.runTackler;
    // los dos defensores más cercanos al choque cierran al lado del placador (doble placaje)
    // (si nadie va a placarle, ensayo con guion por un hueco, nadie cierra: no se ve a dos llegar y no placar)
    const helpers = running && rt
      ? m.user.filter((e) => e.canAct && e !== rt && e.pos !== 15).sort((a, b) => a.dist(this.runTo.x, this.runTo.y) - b.dist(this.runTo.x, this.runTo.y)).slice(0, 2)
      : [];
    for (const e of m.all) {
      if (!e.canAct) continue;
      if (e === r && (running || this.qte)) { if (!running) e.steer(0, 0, d, 20); continue; }
      if (e === this.qte?.tackler) continue;
      if (e === rt && running) continue;
      if (e === this.diver && running && r) {
        // le sale al paso uno de los nuestros, que llega justo y se tira sin poder agarrarle
        e.moveTo(this.diveAt.x, this.diveAt.y, e.maxSpeed * 0.95, d);
        if (e.dist(r.x, r.y) < 1.7) {
          e.state = 'down'; e.timer = 1.0; this.diver = null;
          m.float('¡SE ESCAPA!', r.x, r.y, '#FF7043');
          this.push(`¡Se le escapa a ${shortName(e.p)}!`);
          sfx.ooh(0.6);
        }
        continue;
      }
      if (e.team === 0 && running && r) {
        const hi = helpers.indexOf(e);
        if (hi >= 0) { e.moveTo(this.runTo.x - 1.0, this.runTo.y + (hi ? 1.4 : -1.4), e.maxSpeed * 0.95, d); continue; }
        // la línea sube hacia el portador (los que están cerca de su carril)
        if (e.pos !== 15 && Math.abs(e.ty - r.y) < 14) { e.moveTo(e.tx + 1.6, e.ty + (r.y - e.ty) * 0.12, e.maxSpeed * 0.8, d); continue; }
      }
      // a su sitio para la fase siguiente, a la carrera
      e.hustle(e.tx, e.ty, d, 0.85);
    }
    if (r && this.feed) {
      // el balón vuela del 9 al portador (pasando por la línea si la jugada es a la mano), que ya arranca
      const f = this.feed;
      const b = m.ball;
      const to = f.via[0] ?? r;
      f.t += d;
      const k = Math.min(1, f.t / f.dur);
      b.holder = null; b.state = 'pass';
      b.x = f.fx + (to.x - f.fx) * k; b.y = f.fy + (to.y - f.fy) * k; b.z = 0.9 + Math.sin(k * Math.PI) * 0.7;
      if (k >= 1) {
        if (f.via.length) {
          const v = f.via.shift()!;
          const nx = f.via[0] ?? r;
          this.feed = { fx: v.x, fy: v.y, t: 0, dur: clamp(Math.hypot(nx.x - v.x, nx.y - v.y) / 16, 0.2, 0.45), via: f.via };
        } else { this.feed = null; b.state = 'held'; b.holder = r; }
      }
    }
    if (r && running) {
      this.runT = Math.min(1, this.runT + d / this.runDur);
      r.x = this.runFrom.x + (this.runTo.x - this.runFrom.x) * this.runT;
      r.y = this.runFrom.y + (this.runTo.y - this.runFrom.y) * this.runT;
      r.vx = (this.runTo.x - this.runFrom.x) / this.runDur; r.vy = (this.runTo.y - this.runFrom.y) / this.runDur;
      r.facing = -1;
      r.anim += d * 8;
      if (!this.feed) m.ball.holder = r;
      // placaje normal: el defensor elegido llega al punto final de la carrera a la vez que el portador
      if (rt && rt.canAct && !this.qte) {
        const left = Math.max(0.05, (1 - this.runT) * this.runDur);
        const tx = this.runTo.x - 0.7, ty = this.runTo.y;
        const need = rt.dist(tx, ty) / left;
        rt.moveTo(tx, ty, clamp(need, rt.maxSpeed * 0.6, rt.maxSpeed * 1.7), d, 30);
      }
      // choque con anillo: sale en cuanto el placador llega al portador
      if (this.contactQte && rt && rt.canAct && !this.feed && rt.dist(r.x, r.y) < 1.8) { this.contact(rt); return; }
      if (this.runT >= 1) this.arrive();
    }
    // durante el anillo, el placador se le echa encima
    const tk = this.qte?.tackler;
    if (tk && r && tk.canAct) tk.moveTo(r.x - 0.6, r.y, tk.maxSpeed * 1.15, d);
  }

  /** Fin de la carrera: anillo, ensayo junto a la línea o placaje de un compañero. */
  private arrive() {
    const m = this.m;
    const r = this.runner!;
    r.vx = 0; r.vy = 0;
    this.diver = null;
    if (this.feed) { this.feed = null; m.ball.state = 'held'; m.ball.holder = r; }
    if (this.contactQte) {
      const tk = this.runTackler && this.runTackler.canAct ? this.runTackler : this.nearestDefender(r);
      if (tk) { this.contact(tk); return; }
      this.contactQte = null;
    }
    if (this.tryOnArrival) { this.tryOnArrival = false; this.oppTry(); return; }
    const t2 = this.runTackler;
    // solo cae si hay un defensor encima (el que le placa cae con él)
    if (t2 && t2.canAct && t2.dist(r.x, r.y) < 2.6) {
      r.state = 'down'; r.timer = 0.6;
      t2.state = 'down'; t2.timer = 0.8; t2.x = r.x - 0.7; t2.y = r.y;
      m.stats.tacklesMade++;
      sfx.tackle();
    }
    this.runTackler = null;
    if (!this.qte) this.place();
  }

  private contact(tk: Ent) {
    const src = this.contactQte!;
    this.contactQte = null;
    this.runT = 1;
    this.runTackler = null;
    if (this.runner) { this.runner.vx = 0; this.runner.vy = 0; }
    this.startQte(src, tk);
  }

  private nearestDefender(r: Ent): Ent | null {
    return this.m.user.filter((e) => e.canAct).sort((a, b) => a.dist(r.x, r.y) - b.dist(r.x, r.y))[0] ?? null;
  }

  // ------------------------------------------------------------------ línea rota
  private startChase(r: Ent) {
    const m = this.m;
    this.chase = { runner: r, t: 0 };
    this.chaseFromKick = false;
    this.runner = r;
    this.runT = 1;
    this.runTackler = null;
    this.contactQte = null;
    this.feed = null;
    r.state = 'run';
    m.ball.holder = r; m.ball.state = 'held';
    this.push(`¡${shortName(r.p)} rompe la línea!`);
    sfx.ooh(0.8);
  }

  /** El portador corre hacia la marca esquivando; todos los nuestros le persiguen con anticipación. */
  private updateChase(d: number) {
    const m = this.m;
    const ch = this.chase!;
    const r = ch.runner;
    ch.t += d;
    if (!r.canAct) { this.chase = null; this.x = clamp(r.x, 1, 99); this.y = r.y; this.place(); this.stepT = 0.8; return; }
    // portador: hacia la línea de ensayo, un poco hacia los palos y apartándose del que le viene de frente
    r.runM += Math.hypot(r.vx, r.vy) * d;
    // en la racha imparable corre más que nadie (no se cansa)
    const speed = r.maxSpeed * r.runMul * 0.98;
    let vy = clamp((35 - r.y) * 0.06, -1.2, 1.2);
    const front = m.user.filter((e) => e.canAct && e.x < r.x + 0.5 && e.x > r.x - 9).sort((a, b) => a.dist(r.x, r.y) - b.dist(r.x, r.y))[0];
    if (front) vy += (Math.sign(r.y - front.y) || 1) * clamp(4 - Math.abs(r.y - front.y), 0, 4) * 0.8;
    if (r.y < 6) vy = Math.max(vy, 1.5);
    if (r.y > 64) vy = Math.min(vy, -1.5);
    vy = clamp(vy, -speed * 0.6, speed * 0.6);
    r.steer(-Math.sqrt(Math.max(0, speed * speed - vy * vy)), vy, d, 16);
    r.facing = -1;
    r.anim += d * 2;
    // defensores: persecución (los que van por detrás) y ángulo de cierre (los que están delante)
    const tk = this.qte?.tackler;
    for (const e of m.user) {
      if (!e.canAct) continue;
      if (e === tk) { e.moveTo(r.x - 0.5, r.y, e.maxSpeed * 1.2, d, 24); continue; }
      const dist = e.dist(r.x, r.y);
      const t = clamp(dist / Math.max(1, e.maxSpeed), 0, 1.6);
      // sin frenar al llegar: si corre más, le alcanza (antes se quedaba a un metro, a su ritmo)
      e.moveTo(r.x + r.vx * t, clamp(r.y + r.vy * t, 1, 69), e.maxSpeed, d, 20, 40);
    }
    // apoyos del portador: los tres más cercanos le siguen por detrás; el resto, al trote
    const sup = m.opp.filter((e) => e !== r && e.canAct).sort((a, b) => a.dist(r.x, r.y) - b.dist(r.x, r.y));
    sup.forEach((e, i) => {
      if (i < 3) e.moveTo(r.x + 3 + i * 1.5, clamp(r.y + (i % 2 ? 3 : -3), 1, 69), e.maxSpeed * 0.95, d);
      else e.moveTo(e.x - 2, e.y, e.maxSpeed * 0.5, d);
    });
    if (this.qte) return;
    if (r.x <= 0.3) { this.chase = null; this.oppTry(); return; }
    // el primero que le alcanza: anillo de placaje
    if (ch.t > 0.35) {
      const catcher = m.user.filter((e) => e.canAct && e.dist(r.x, r.y) < 1.5).sort((a, b) => a.dist(r.x, r.y) - b.dist(r.x, r.y))[0];
      if (catcher) {
        this.push(`¡${shortName(catcher.p)} le alcanza!`);
        this.startQte('cover', catcher);
      }
    }
  }

  // ------------------------------------------------------------------ patadas
  private kickTo(tx: number, ty: number, then: () => void) {
    const m = this.m;
    const b = m.ball;
    const fx = b.x, fy = b.y;
    this.kickAnim = { fx, fy, tx, ty, t: 0, dur: clamp(Math.hypot(tx - fx, ty - fy) / 20, 0.9, 2.2), then };
    b.holder = null; b.state = 'air';
    this.runner = null; this.runT = 1; this.runTackler = null; this.contactQte = null; this.feed = null;
    sfx.kick();
  }

  private updateKick(d: number) {
    const k = this.kickAnim!;
    const b = this.m.ball;
    k.t += d;
    const u = Math.min(1, k.t / k.dur);
    b.x = k.fx + (k.tx - k.fx) * u; b.y = k.fy + (k.ty - k.fy) * u; b.z = Math.sin(u * Math.PI) * (3 + k.dur * 5);
    // nuestro zaguero y alas van a por el balón (el más cercano, debajo; los otros dos, cubriendo); los tres
    // rivales más rápidos en llegar suben a presionar la recepción; los demás se giran y suben hacia donde cae
    const ly = clamp(k.ty, 2, 68);
    const back = this.m.user.filter((e) => e.canAct && (e.pos === 15 || e.pos === 11 || e.pos === 14)).sort((a, b) => a.dist(k.tx, ly) - b.dist(k.tx, ly));
    const chasers = this.m.opp.filter((e) => e.canAct && e.state !== 'down').sort((a, b) => a.dist(k.tx, ly) - b.dist(k.tx, ly)).slice(0, 3);
    for (const e of this.m.all) {
      if (!e.canAct) continue;
      const bi = back.indexOf(e);
      if (bi === 0) e.moveTo(k.tx + 0.6, ly, e.maxSpeed, d);
      else if (bi > 0) e.moveTo(k.tx - 4, clamp(ly + (bi === 1 ? -7 : 7), 2, 68), e.maxSpeed * 0.9, d);
      else if (chasers.includes(e)) e.moveTo(k.tx + 1, clamp(ly + (e.y - ly) * 0.3, 2, 68), e.maxSpeed, d);
      else e.moveTo(e.x + (k.tx - e.x) * 0.5, e.y + (k.ty - e.y) * 0.2, e.maxSpeed * 0.55, d);
    }
    if (u >= 1) { const cb = k.then; this.kickAnim = null; b.z = 0; b.state = 'dead'; cb(); }
  }

  /** La patada larga cae en el campo: o la cazamos al vuelo o bota y es de quien llegue antes. */
  private landKick(land: number, ly: number) {
    const m = this.m;
    const b = m.ball;
    const k = { dx: land - this.x, dy: ly - this.y };
    const catcher = m.user.filter((e) => e.canAct).sort((a, c) => a.dist(land, ly) - c.dist(land, ly))[0];
    if (catcher && catcher.dist(land, ly) < 1.8 && m.rng.chance(clamp(0.62 + catcher.attr.catching * 0.035, 0.6, 0.95))) {
      b.x = land; b.y = ly; b.z = 1.2;
      this.push(`${displayName(catcher.p)} la caza al vuelo`);
      this.userGather(catcher, true);
      return;
    }
    if (catcher && catcher.dist(land, ly) < 1.8) { this.push(`¡A ${shortName(catcher.p)} se le escapa!`); m.float('¡SE LE ESCAPA!', land, ly, '#FF5252'); }
    else this.push('¡Bota el balón!');
    // bote de balón oval: sigue la dirección de la patada, frenado y con un quiebro
    const n = Math.max(1, Math.hypot(k.dx, k.dy));
    b.holder = null; b.state = 'loose'; b.x = land; b.y = ly; b.z = 0.05;
    b.vx = (k.dx / n) * m.rng.range(3, 7); b.vy = (k.dy / n) * m.rng.range(3, 7) + m.rng.range(-2.5, 2.5); b.vz = m.rng.range(3, 5);
    b.bounces = 1;
    this.loose = { t: 0, miss: new Map() };
    sfx.click();
  }

  /** Balón suelto: bota y rueda; los tres más cercanos de cada equipo van a por él y el resto se acerca. */
  private updateLoose(d: number) {
    const m = this.m;
    const b = m.ball;
    const L = this.loose!;
    L.t += d;
    // física del bote
    b.vz -= 18 * d;
    b.x += b.vx * d; b.y += b.vy * d; b.z += b.vz * d;
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < -1.2) {
        b.vz = -b.vz * 0.5; b.bounces++;
        // el oval bota raro
        b.vx *= m.rng.range(0.55, 1.05); b.vy = b.vy * 0.7 + m.rng.range(-2.2, 2.2);
      } else { b.vz = 0; b.vx *= Math.max(0, 1 - 2.2 * d); b.vy *= Math.max(0, 1 - 2.2 * d); }
    }
    // fuera por la banda tras botar: touch nuestra
    if (b.y < 0 || b.y > 70) {
      const side: 'top' | 'bottom' = b.y < 0 ? 'top' : 'bottom';
      const tx = clamp(b.x, 5, 95);
      this.loose = null; b.vx = b.vy = b.vz = 0; b.state = 'dead';
      this.push('Sale por la banda');
      this.end(() => m.banner('TOUCH', 'Saque de lateral nuestro', 1.1, '#FFFFFF', () => m.lineout(tx, side, true)));
      return;
    }
    // muerta tras la línea de balón muerto: saque de 22 nuestro
    if (b.x < -9) {
      this.loose = null; b.vx = b.vy = b.vz = 0; b.state = 'dead';
      this.push('Balón muerto');
      this.end(() => m.banner('BALÓN MUERTO', 'Saque de 22 nuestro', 1.2, '#7CFC6A', () => m.dropOut(0)));
      return;
    }
    // jugadores: los tres más cercanos de cada equipo, a por el balón (anticipando el bote); el resto se acerca
    for (const team of [m.user, m.opp]) {
      const list = team.filter((e) => e.canAct && e.state !== 'down').sort((a, c) => a.dist(b.x, b.y) - c.dist(b.x, b.y));
      list.forEach((e, i) => {
        if (i < 3) {
          const t = clamp(e.dist(b.x, b.y) / Math.max(1, e.maxSpeed), 0, 0.8);
          e.moveTo(b.x + b.vx * t, clamp(b.y + b.vy * t, 0.5, 69.5), e.maxSpeed, d, 22);
        } else e.moveTo(e.x + (b.x - e.x) * 0.4, e.y + (b.y - e.y) * 0.25, e.maxSpeed * 0.5, d);
      });
    }
    // recogida: el primero que llega con el balón a mano (si se le escapa, rebota y espera un momento)
    for (const [e, cd] of L.miss) L.miss.set(e, cd - d);
    if (L.t > 0.25 && b.z < 1.8) {
      const near = m.all.filter((e) => e.canAct && e.state !== 'down' && e.dist(b.x, b.y) < 1.1 && (L.miss.get(e) ?? 0) <= 0)
        .sort((a, c) => a.dist(b.x, b.y) - c.dist(b.x, b.y))[0];
      if (near) {
        const p = clamp(0.5 + near.attr.catching * 0.045 - b.z * 0.12 - Math.hypot(b.vx, b.vy) * 0.03, 0.3, 0.95);
        if (m.rng.chance(p)) {
          this.loose = null; b.vx = b.vy = b.vz = 0;
          if (near.team === 0) this.userGather(near, false); else this.oppGather(near);
          return;
        }
        L.miss.set(near, 0.6);
        m.float('¡SE LE ESCAPA!', near.x, near.y, near.team === 0 ? '#FF5252' : '#7CFC6A');
        b.vz = m.rng.range(1.5, 3); b.vx = m.rng.range(-3, 3); b.vy = m.rng.range(-3, 3); b.z = Math.max(b.z, 0.3);
      }
    }
    // tanto tiempo suelta, que al final alguien se tira encima: el nuestro más cercano
    if (L.t > 7) {
      const e = m.user.filter((u) => u.canAct).sort((a, c) => a.dist(b.x, b.y) - c.dist(b.x, b.y))[0];
      if (e) { this.loose = null; b.vx = b.vy = b.vz = 0; this.userGather(e, false); }
    }
  }

  /** La cogemos nosotros: se sigue jugando, ahora atacamos (en nuestra zona de ensayo, saque de 22). */
  private userGather(e: Ent, full: boolean) {
    const m = this.m;
    const b = m.ball;
    b.holder = e; b.state = 'held'; b.vx = b.vy = b.vz = 0;
    this.push(`¡${shortName(e.p)} recoge!`);
    sfx.good();
    if (e.x <= 0) {
      this.end(() => m.banner('LA POSAMOS EN NUESTRA ZONA', 'Saque de 22 nuestro', 1.2, '#7CFC6A', () => m.dropOut(0)));
      return;
    }
    m.float(full ? '¡CAZADA!' : '¡RECOGIDA!', e.x, e.y, '#7CFC6A');
    this.ended = true;
    m.userBall(clamp(e.x, 1, 99), e.y, 'restart', false, { continuous: true, carrier: e });
  }

  /** La coge el rival: corre hacia nuestra línea y le tenemos que alcanzar (o ensayo). */
  private oppGather(e: Ent) {
    const m = this.m;
    this.push(`¡${shortName(e.p)} recoge la patada!`);
    m.float('¡LA RECOGEN!', e.x, e.y, '#FF7043');
    sfx.bad();
    if (e.x <= 0.3) { m.ball.holder = e; m.ball.state = 'held'; this.oppTry(); return; }
    this.startChase(e);
    this.chaseFromKick = true;
    this.log[this.log.length - 1] = `¡${shortName(e.p)} recoge y corre!`;
  }

  private push(s: string) { this.log.push(s); if (this.log.length > 3) this.log.shift(); }

  /** Nombre de la jugada encima del portador (la carga no se anuncia: es la de siempre). */
  private announce(label: string) {
    const r = this.runner;
    if (r && this.play !== 'carga') this.m.float(label, r.x, r.y, '#FF7043');
  }

  private pickRunner(): Ent {
    const rng = this.m.rng;
    if (this.firstRunner && this.firstRunner.canAct) { const f = this.firstRunner; this.firstRunner = null; return f; }
    this.firstRunner = null;
    // sólo jugadores cerca del balón (nadie aparece de la nada)
    const pool = this.m.opp.filter((e) => e.canAct && e.pos !== 9).sort((a, b) => a.dist(this.x, this.y) - b.dist(this.x, this.y)).slice(0, 6);
    const fw = pool.filter((e) => e.pos <= 8), bk = pool.filter((e) => e.pos > 9);
    return (rng.chance(0.55) && fw.length ? rng.pick(fw) : rng.pick(bk.length ? bk : pool));
  }

  /**
   * Jugada de la fase: quién lleva el balón, por dónde corre y por quién pasa antes. Si falta alguien
   * (lesionado, en el suelo), sale una carga.
   */
  private callPlay(): { play: OppPlay; runner: Ent | null; via: Ent[]; ty?: number } {
    const m = this.m;
    const rng = m.rng;
    const by = (n: number) => m.opp.find((e) => e.pos === n && e.canAct) || null;
    const near = this.x < 12; // junto a la línea de ensayo: casi siempre carga de delanteros
    const w: [OppPlay, number][] = near ? [['carga', 0.72], ['mano', 0.18], ['cruce', 0.1], ['zaguero', 0]] : [['carga', 0.45], ['mano', 0.25], ['cruce', 0.18], ['zaguero', 0.12]];
    let r = rng.next() * w.reduce((s, [, p]) => s + p, 0);
    let play: OppPlay = 'carga';
    for (const [p, q] of w) { if ((r -= q) < 0) { play = p; break; } }
    const ten = by(10), twelve = by(12), thirteen = by(13);
    // lado abierto: hacia donde hay más campo desde el ruck
    const open = this.y < 35 ? 1 : -1;
    if (play === 'mano' && ten && twelve) {
      const wing = [by(11), by(14)].filter(Boolean).sort((a, c) => (c!.y - a!.y) * open)[0] || thirteen;
      if (wing) return { play, runner: wing, via: [ten, twelve, ...(thirteen && wing !== thirteen ? [thirteen] : [])] };
    }
    if (play === 'cruce' && ten && (twelve || thirteen)) {
      const c = twelve || thirteen!;
      // corta hacia dentro, contra la defensa que se abre hacia fuera
      return { play, runner: c, via: [ten], ty: clamp(c.y - open * 6, 6, 64) };
    }
    if (play === 'zaguero' && ten) {
      const fb = by(15);
      if (fb && twelve && thirteen) return { play, runner: fb, via: [ten], ty: clamp((twelve.y + thirteen.y) / 2, 6, 64) };
    }
    return { play: 'carga', runner: null, via: [] };
  }

  /** Prepara la carrera de la fase: pase del 9, portador y placador que le espera. */
  private animateGain(gain: number, keepRunner = false, call?: { runner: Ent | null; via: Ent[]; ty?: number }) {
    const m = this.m;
    const r = keepRunner && this.runner && this.runner.canAct ? this.runner : call?.runner && call.runner.canAct ? call.runner : this.pickRunner();
    const b = m.ball;
    this.runner = r;
    this.diver = null;
    // sale desde donde está (recibe el pase del 9), no desde el punto del balón
    this.runFrom = { x: r.x, y: r.y };
    this.x = clamp(this.x - gain, -2, 99);
    this.y = clamp((call?.ty ?? r.y) + m.rng.normal(0, call?.ty != null ? 1.5 : 3), 6, 64);
    this.runTo = { x: this.x, y: this.y };
    this.runT = 0;
    this.runDur = clamp(Math.hypot(this.runTo.x - r.x, this.runTo.y - r.y) / 6.5, 0.6, 2.4);
    // pase desde el ruck (o desde quien la tenga) hasta el portador, por la línea si la jugada lo pide
    const via = !keepRunner && call ? call.via.filter((e) => e.canAct && e !== r) : [];
    const first = via[0] ?? r;
    const pd = Math.hypot(b.x - first.x, b.y - first.y);
    this.feed = !keepRunner && b.holder !== r && (pd > 1.5 || via.length) ? { fx: b.x, fy: b.y, t: 0, dur: clamp(pd / 16, 0.25, 0.6), via } : null;
    if (via.length) this.runDur = Math.max(this.runDur, 0.45 + via.length * 0.32);
    if (!this.feed) { b.holder = r; b.state = 'held'; }
    // el defensor que antes puede llegar al final de la carrera es quien le placa
    const to = this.runTo;
    this.runTackler = m.user.filter((e) => e.canAct).sort((a, c) => a.dist(to.x, to.y) / a.maxSpeed - c.dist(to.x, to.y) / c.maxSpeed)[0] || null;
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
      const side: 'top' | 'bottom' = this.y < 35 ? 'top' : 'bottom';
      this.kickTo(clamp(x - 8, 5, 95), side === 'top' ? 0 : 70, () => this.end(() => m.lineout(clamp(x - 8, 5, 95), side, true)));
      return;
    }

    if (this.drill) {
      this.animateGain(m.rng.range(1, 3));
      this.push(`Fase ${this.phase}`);
      this.contactQte = 'routine';
      return;
    }

    if (this.scripted === undefined) {
      this.scripted = rng.chance(this.scriptChance);
      m.scriptCool = this.scripted ? 1 : Math.max(0, m.scriptCool - 1);
    }
    if (this.scripted) { this.scriptStep(); return; }

    // jugada de la fase: a la mano y la entrada del 15 rompen más pero se equivocan más; la carga, al revés
    const call = this.callPlay();
    this.play = call.play;
    const BREAK: Record<OppPlay, number> = { carga: 0.6, mano: 1.35, cruce: 1.15, zaguero: 1.4 };
    const ERR: Record<OppPlay, number> = { carga: 0.8, mano: 1.4, cruce: 1.1, zaguero: 1.2 };
    // un rival de otra categoría (edge > 0) rompe más, regala menos y casi no patea
    const edge = m.edge;
    const A = this.push2;
    const pTurn = clamp((0.08 - diff * 0.022) / A, 0.03 - 0.02 * edge, 0.3);
    const pPenUser = 0.05 - 0.02 * edge;
    const pPenOpp = clamp(0.045 + diff * 0.01, 0.02, 0.09);
    const pBreak = clamp((0.11 + diff * 0.022) * A, 0.02, 0.3 + 0.16 * edge) * BREAK[call.play];
    // patada táctica: desde su 22 casi siempre (para salir), en su campo a menudo (para ganar metros) y en el nuestro de
    // vez en cuando (a la espalda); un rival de otra categoría patea algo menos, prefiere jugarla
    const pKick = (x > 78 ? (this.phase <= 2 ? 0.6 : 0.4) : x > 55 ? 0.22 : x > 30 ? 0.08 : 0) * (1 - 0.35 * edge);
    const pErr = clamp((0.05 - diff * 0.006) / Math.sqrt(A), 0.015, 0.1) * ERR[call.play];
    const label = oppPlayLabel(call.play, isHouse(this.tla));
    let r = rng.next();
    const tackler = this.userTackler();

    if ((r -= pTurn) < 0) {
      m.stats.turnoversWon++;
      m.stats.tacklesMade++;
      sfx.good(); crowd.react('cheer', 0.7);
      this.push(`¡Robo de ${displayName(tackler.p)}!`);
      this.end(() => m.banner('¡RECUPERACIÓN!', `${displayName(tackler.p)} roba el balón`, 1.3, '#7CFC6A', () => m.userBall(x, this.y, 'ruck', false)));
      return;
    }
    if ((r -= pPenUser) < 0) {
      sfx.whistle(); crowd.react('cheer', 0.6);
      this.push(`Golpe a favor: ${this.tla} en fuera de juego`);
      this.end(() => m.penalty(x, this.y, `Fuera de juego de ${this.tla}`));
      return;
    }
    if ((r -= pPenOpp) < 0) {
      sfx.whistle(); sfx.boo();
      // el golpe se pita por algo nuestro: se dice por qué (si no, parece que patean a touch y sacan ellos sin más)
      const why = rng.pick(['fuera de juego nuestro', 'manos en el ruck', 'placaje alto', 'no soltar tras el placaje']);
      m.float('¡GOLPE!', x, this.y, '#FF7043');
      if (x < 42 && L >= 3 && rng.chance(0.75)) {
        const p = clamp(0.4 + L * 0.05 - x * 0.006, 0.2, 0.92);
        this.push(`Golpe para ${this.tla} (${why}): ¡a palos!`);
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
      // patada a touch y touch suya más adelante
      const tx = clamp(x - rng.range(12, 25), 6, 94);
      const side: 'top' | 'bottom' = this.y < 35 ? 'top' : 'bottom';
      this.push(`Golpe para ${this.tla} (${why}): patada a touch`);
      this.kickTo(tx, side === 'top' ? 0 : 70, () => {
        m.flagUp = 2;
        this.end(() => m.banner(`GOLPE ${this.tla}`, `Por ${why} · patean a touch y el saque es suyo`, 1.6, '#FF7043', () => m.lineout(tx, side, false)));
      });
      return;
    }
    if ((r -= pKick) < 0) {
      const land = clamp(x - rng.range(22, 30 + Math.min(L, 12) * 2), 8, 96);
      this.push(`${this.tla} patea en largo`);
      // desde su 22, mejor a touch (sale seguro); más adelante, en largo para que la persigan
      const toTouch = rng.chance(x > 78 ? 0.7 : 0.45);
      const side: 'top' | 'bottom' = rng.chance(0.5) ? 'top' : 'bottom';
      const ly = toTouch ? (side === 'top' ? 0 : 70) : clamp(35 + rng.range(-20, 20), 8, 62);
      this.kickTo(land, ly, () => {
        if (toTouch) this.end(() => m.banner('TOUCH', 'Saque de lateral nuestro', 1.1, '#FFFFFF', () => m.lineout(land, side, true)));
        else this.landKick(land, ly);
      });
      return;
    }
    if ((r -= pErr) < 0) {
      sfx.whistle();
      this.push(call.play === 'carga' ? `¡Avant de ${this.tla}!` : `${label}: ¡avant de ${this.tla}!`);
      this.end(() => m.banner('¡AVANT RIVAL!', 'Melé a favor', 1.2, '#7CFC6A', () => m.scrum(x, this.y, true)));
      return;
    }
    if ((r -= pBreak) < 0) {
      // ruptura: el portador encuentra un hueco y solo queda el anillo del que le sale al paso
      this.animateGain(rng.range(5, 9) + (call.play === 'carga' ? 0 : 2), false, call);
      if (this.runTo.x < 2) { this.runTo.x = 2; this.x = 2; }
      this.contactQte = 'break';
      this.announce(label);
      this.push(`${label}: ¡ruptura de ${shortName(this.runner!.p)}!`);
      return;
    }
    // Fase normal: la carga gana poco y segura; las jugadas por fuera, más o nada
    const base = (rng.range(-1, 3 + L * 0.72) - (D - 6) * 0.35) * Math.sqrt(this.push2);
    const gain = call.play === 'carga' ? base * 0.8 : call.play === 'mano' ? base * 1.25 + rng.range(-1.5, 1.5) : base * 1.1;
    this.animateGain(gain, false, call);
    this.announce(label);
    this.push(gain >= 0 ? `Fase ${this.phase} · ${label}: +${Math.round(gain)} m` : `Fase ${this.phase} · ${label}: placaje de ${shortName(tackler.p)} (${Math.round(gain)} m)`);
    if (this.x <= 0) { this.tryOnArrival = true; return; }
    // muchos placajes se juegan con el anillo; el resto los hacen los compañeros solos
    if (rng.chance(this.qteCount < 4 ? 0.5 : 0.3)) this.contactQte = 'routine';
  }

  private startQte(source: 'break' | 'routine' | 'cover', who?: Ent) {
    const r = this.runner;
    const tackler = who || (r && this.nearestDefender(r)) || this.userTackler();
    this.qteCount++;
    this.runTackler = null;
    const win = (3 + tackler.attr.tackling * 0.45) * (1 - 0.35 * this.m.edge);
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
    q.r -= (dt / this.m.timeScale) * 46 * (1 + 0.3 * this.m.edge);
    if (q.r < 2) { q.done = true; q.result = 'miss'; q.t = 0; sfx.bad(); }
  }

  private tapQte() {
    const q = this.qte!;
    if (q.done) return;
    const d = Math.abs(q.r - 12);
    q.result = d < q.window * 0.45 ? 'perfect' : d < q.window ? 'good' : 'miss';
    q.done = true;
    q.t = 0;
    if (q.result === 'miss') { sfx.bad(); sfx.ooh(0.6); } else { sfx.tackle(); }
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
      // pegado a la banda y yendo hacia fuera: el placaje le saca del campo y el saque es nuestro
      if (runner && this.pushOut(runner, q.tackler, q.result === 'perfect')) return;
      if (runner && this.beatTackle(runner, q.tackler, q.result === 'perfect')) return;
      // placaje de verdad: el placador está encima del portador y caen los dos; ahí se forma el ruck
      this.chase = null;
      if (runner) {
        runner.state = 'down'; runner.timer = 0.6; runner.vx = runner.vy = 0;
        q.tackler.x = runner.x - 0.7; q.tackler.y = runner.y;
        q.tackler.state = 'down'; q.tackler.timer = 0.8;
        this.x = clamp(runner.x, 1, 99); this.y = clamp(runner.y, 4, 66);
      }
      m.stats.tacklesMade++;
      // (en un ataque con guion el placaje les para, pero no se roba)
      if (q.result === 'perfect' && runner && !this.scripted && rng.chance(this.stealChance(q.tackler, runner, q.source))) {
        m.stats.turnoversWon++;
        this.push(`¡Placaje y robo de ${name}!`);
        sfx.good();
        this.end(() => m.banner('¡PLACAJE PERFECTO!', `${name} recupera`, 1.3, '#7CFC6A', () => m.userBall(this.x, this.y, 'ruck', false)));
        return;
      }
      if (q.result === 'perfect') { this.push(`¡Placaje dominante de ${name}!`); this.x = clamp(this.x + 2, 1, 99); }
      else this.push(`Placaje de ${name}`);
      this.place();
      this.stepT = 0.8;
      return;
    }
    // fallado: el placador se va al suelo y el portador rompe la línea (le persiguen los demás)
    m.log.tacklesMissed++;
    { const n = shortName(q.tackler.p); m.log.missedBy[n] = (m.log.missedBy[n] || 0) + 1; }
    q.tackler.state = 'down'; q.tackler.timer = 1.0;
    if (runner && runner.canAct) {
      if (this.chase) this.chase.t = 0;
      else this.startChase(runner);
      return;
    }
    this.place();
    this.stepT = 0.8;
  }

  /**
   * Fase del ataque con guion, que se ve como cualquier otra: avance normal (de 3 a 8 m, con el anillo de placaje tantas
   * veces como en una posesión normal; a veces una ruptura de 12 a 20 m que acaba placando uno de los nuestros que
   * llega). Placar bien les para (el perfecto les tira), pero en estas posesiones no se roba. Cerca de la línea ensayan
   * de forma corriente, en una fase sin anillo: pick and go (a veces tras una carga que se para junto a la línea), un
   * hueco por fuera o el 9 por el lado cerrado (en los huecos, uno de los nuestros sale al paso y se le escapa).
   */
  private scriptStep() {
    const m = this.m;
    const rng = m.rng;
    const call = this.callPlay();
    this.play = call.play;
    const label = oppPlayLabel(call.play, isHouse(this.tla));
    const left = this.x;
    if (left <= 5) {
      // a veces, antes, una carga que paramos con el anillo a un paso de la línea
      if (!this.lineRing && this.phase > 1 && rng.chance(0.45)) {
        this.lineRing = true;
        this.animateGain(Math.max(0.5, left - rng.range(1.2, 2.4)), false, { runner: null, via: [], ty: this.y });
        this.push(`Fase ${this.phase} · carga junto a la línea`);
        this.contactQte = 'routine';
        return;
      }
      // pick and go: se tira por encima del ruck y la posa
      this.animateGain(left + 0.8, false, { runner: null, via: [], ty: this.y });
      this.push(`Fase ${this.phase} · pick and go junto a la línea`);
      this.runTackler = null;
      this.tryOnArrival = true;
      return;
    }
    const nine = m.opp.find((e) => e.pos === 9 && e.canAct);
    if (nine && left <= 15 && this.phase > 1 && rng.chance(0.25)) {
      // el 9 sale solo por el lado cerrado, pegado al ruck
      const closed = this.y < 35 ? -1 : 1;
      this.animateGain(left + 0.8, false, { runner: nine, via: [], ty: clamp(this.y + closed * rng.range(3, 7), 6, 64) });
      this.push(`¡${shortName(nine.p)} se cuela por el lado cerrado!`);
      this.runTackler = null;
      this.tryOnArrival = true;
      this.setDiver();
      return;
    }
    if (left <= 22 && this.phase > 1 && rng.chance(0.28)) {
      // la mueven a la mano y aparece un hueco por fuera: el ala entra sin que le lleguen
      this.animateGain(left + 0.8, false, call);
      this.announce(label);
      this.push(`${label}: ¡hueco por fuera de ${shortName(this.runner!.p)}!`);
      this.runTackler = null;
      this.tryOnArrival = true;
      this.setDiver();
      return;
    }
    const brk = left > 25 && rng.chance(0.18);
    const gain = Math.min(left - 1, brk ? rng.range(12, 20) : rng.range(3, 8));
    this.animateGain(gain, false, call);
    this.announce(label);
    this.push(brk ? `${label}: ¡rompe ${shortName(this.runner!.p)}! le para el que cubre (+${Math.round(gain)} m)` : `Fase ${this.phase} · ${label}: +${Math.round(gain)} m`);
    // como en cualquier posesión, muchos placajes se juegan con el anillo
    if (!brk && rng.chance(this.qteCount < 4 ? 0.5 : 0.3)) this.contactQte = 'routine';
  }

  /** Hueco del guion: el nuestro más cercano a la carrera (si lo hay cerca) sale al paso y se tira sin llegar. */
  private setDiver() {
    const F = this.runFrom, T = this.runTo;
    const vx = T.x - F.x, vy = T.y - F.y, l2 = vx * vx + vy * vy || 1;
    let best: Ent | null = null, bd = 9;
    for (const e of this.m.user) {
      if (!e.canAct) continue;
      const s = clamp(((e.x - F.x) * vx + (e.y - F.y) * vy) / l2, 0.3, 0.85);
      const px = F.x + vx * s, py = F.y + vy * s;
      const dd = e.dist(px, py);
      // llega por un lado de la carrera, no se planta delante
      if (dd < bd) { bd = dd; best = e; this.diveAt = { x: px, y: py + (Math.sign(e.y - py) || 1) * 1.2 }; }
    }
    this.diver = best;
  }

  /**
   * Placaje junto a la banda (a menos de 3 m) con el portador yendo hacia fuera (o placado desde dentro): con buena
   * probabilidad (más si el anillo ha sido perfecto) le saca del campo. Touch nuestra.
   */
  private pushOut(r: Ent, tk: Ent, perfect: boolean): boolean {
    const m = this.m;
    const near = Math.min(r.y, 70 - r.y), out = r.y < 35 ? -1 : 1;
    const dir = this.chase ? r.vy : this.runTo.y - this.runFrom.y;
    if (near >= 3 || !(dir * out > 0.2 || (tk.y - r.y) * out < -0.3)) return false;
    if (!m.rng.chance(clamp((perfect ? 0.75 : 0.5) + (tk.attr.strength - r.attr.strength) * 0.05 + (1 - near / 3) * 0.2, 0.3, 0.95))) return false;
    this.chase = null;
    r.state = 'down'; r.timer = 0.8; r.vx = r.vy = 0; r.y = out < 0 ? -0.6 : 70.6;
    tk.state = 'down'; tk.timer = 0.8; tk.x = r.x - 0.4; tk.y = r.y - out * 0.7;
    m.stats.tacklesMade++;
    sfx.tackle(); sfx.good();
    m.float('¡FUERA!', r.x, r.y, '#7CFC6A');
    this.push(`¡${shortName(tk.p)} le saca del campo!`);
    this.end(() => m.banner('¡A TOUCH!', `${displayName(tk.p)} le saca por la banda · saque nuestro`, 1.3, '#7CFC6A', () => m.lineout(clamp(r.x, 1, 99), out < 0 ? 'top' : 'bottom', true)));
    return true;
  }

  /**
   * Robo tras un placaje perfecto: no es automático. Depende de la media del placador (placaje y fuerza), de lo fuerte
   * que es el portador, de cuántos apoyos suyos llegan al ruck y de la diferencia de nivel; en una persecución (va solo)
   * es más fácil.
   */
  private stealChance(tk: Ent, r: Ent, source: 'break' | 'routine' | 'cover'): number {
    const sup = this.m.opp.filter((e) => e !== r && e.canAct && e.dist(r.x, r.y) < 5).length;
    const own = (tk.attr.tackling + tk.attr.strength) / 2;
    const p = 0.1 + (own - 6) * 0.06 - (r.attr.strength - 6) * 0.03 - sup * 0.06 + (source === 'routine' ? 0 : 0.12)
      - clamp(this.L - this.m.userLevel, -3, 6) * 0.03;
    return clamp(p / Math.sqrt(this.push2), 0.04, 0.6);
  }

  /**
   * Aunque el anillo salga bien, un rival bueno a veces gana igual: pegado a la línea la posa con la inercia del
   * placaje, y con un placaje solo bueno (no perfecto) puede descargar a un compañero que llega lanzado.
   */
  private beatTackle(r: Ent, tk: Ent, perfect: boolean): boolean {
    const m = this.m;
    const rng = m.rng;
    const A = this.push2;
    // placaje perfecto a uno de media parecida: no se zafa ni la posa (solo uno claramente mejor puede)
    if (perfect && this.L - m.userLevel <= 1.5) return false;
    if (r.x <= 3 && rng.chance(clamp(((perfect ? 0.2 : 0.5) + (this.L - 6) * 0.04) * A, 0.05, 0.9))) {
      tk.state = 'down'; tk.timer = 0.8;
      r.x = Math.min(r.x, -0.4); r.state = 'down'; r.timer = 0.8; r.vx = r.vy = 0;
      this.push(`¡${shortName(r.p)} la posa con el placaje encima!`);
      this.oppTry();
      return true;
    }
    if (!rng.chance(clamp((perfect ? 0.04 : 0.1) * A + (this.L - 6) * 0.03, 0.02, 0.45))) return false;
    const sup = m.opp.filter((e) => e !== r && e.canAct && e.dist(r.x, r.y) < 5).sort((a, b) => a.dist(r.x, r.y) - b.dist(r.x, r.y))[0];
    if (!sup) return false;
    tk.state = 'down'; tk.timer = 1.0;
    r.state = 'down'; r.timer = 0.6; r.vx = r.vy = 0;
    this.chase = null;
    this.push(`¡Offload de ${shortName(r.p)}!`);
    m.float('¡OFFLOAD!', r.x, r.y, '#FF7043');
    this.startChase(sup);
    return true;
  }

  private oppTry() {
    const m = this.m;
    const rng = m.rng;
    this.chase = null;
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

  private tickPending(dt: number) {
    if (!this.pending) return;
    this.pendingT -= dt;
    if (this.pendingT <= 0) { const cb = this.pending; this.pending = null; cb(); }
  }

  pointerDown(x: number, y: number) {
    if (this.qte) { this.tapQte(); return; }
    if (!this.chase && !this.loose && hit(this.fastBtn, x, y)) { this.fast = !this.fast; sfx.click(); }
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
    this.fastBtn.x = VIEW_W - 58;
    if (!this.qte && !this.chase && !this.loose) drawButton(ctx, this.fastBtn);
    if (this.chase && !this.qte) textOutline(ctx, this.chaseFromKick ? '¡HAN RECOGIDO LA PATADA! ¡A POR ÉL!' : '¡LÍNEA ROTA! ¡A POR ÉL!', VIEW_W / 2, 40, '#FF7043');
    if (this.loose) textOutline(ctx, '¡BALÓN SUELTO!', VIEW_W / 2, 40, '#FFD54F');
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
        textOutline(ctx, q.source === 'cover' ? '¡LE ALCANZAS! ¡TOCA YA!' : '¡PLACAJE! ¡TOCA YA!', VIEW_W / 2, 40, '#FFD54F');
        text(ctx, `${displayName(q.tackler.p)} (Pla ${q.tackler.attr.tackling})`, VIEW_W / 2, 60, '#FFFFFF', 'center');
      } else {
        const lbl = q.result === 'perfect' ? '¡PERFECTO!' : q.result === 'good' ? '¡BIEN!' : '¡FALLADO!';
        textOutline(ctx, lbl, VIEW_W / 2, 40, q.result === 'miss' ? '#FF5252' : '#7CFC6A');
      }
      ctx.lineWidth = 1;
    }
  }
}
