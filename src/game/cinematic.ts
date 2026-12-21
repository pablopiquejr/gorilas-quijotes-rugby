import type { Appearance, Kit, Player } from '../data/types';
import { COLORS, FONT, FONT_BIG, VIEW_H, VIEW_W, WORLD_W, wx, wy } from './constants';
import { buildStadium, ceferinoFans, drawBarHut, drawBBQ, drawFan, updateSmoke, type Fan, type Smoke, type StadiumTheme } from './render/field';
import { FRAME, makeSprite, spriteKey, type SpriteSet } from './render/sprites';
import { bubble, ellipse, text, textOutline } from './render/draw';
import { PORTRAIT_H, PORTRAIT_W, STARS, portrait, starOf, type Star } from './render/portraits';
import { mulberry32 } from './rng';
import { displayName } from '../data/positions';
import { sfx } from './audio';
import { COACH_KIT, COACH_LOOK, POLLO_FAN } from './Match';

/**
 * Escenas del final de la campaña, con el arte del juego:
 *  - 'cup': los Gorilas levantan la copa (o la pancarta del ascenso) delante de la grada del Ceferino,
 *    la broma de la DH ("somos un equipo social") y la llamada de la Selección Española.
 *  - 'asado': tercer tiempo con la Selección; Pollo les da la chapa a todos. FIN de la campaña.
 */
export type CineKind = 'cup' | 'asado';

export interface CineData {
  kind: CineKind;
  /** XV de los Gorilas en orden de puesto (el 8 levanta la copa). */
  squad: Player[];
  pollo: Player | null;
  spain: Player[];
  gqjKit: Kit;
  espKit: Kit;
  title: string;
  sub: string;
  reason: 'champion' | 'ascent';
  /** Copa (campeones) o pancarta (ascenso sin ser primeros). */
  cup: boolean;
  /** Resultado contra España (asado). */
  won: boolean | null;
  score: string;
  /** Temporadas de la campaña, para el FIN. */
  summary: string[];
  logos: { me: HTMLImageElement; esp: HTMLImageElement };
  special: { date: string; venue: string };
}

const Z = 2; // zoom: 1 px de mundo = 2 px lógicos
const VW = VIEW_W / Z, VH = VIEW_H / Z;

interface Actor {
  sprite: SpriteSet;
  x: number; y: number; // metros
  tx: number; ty: number;
  speed: number;
  facing: 1 | -1;
  pose: 'stand' | 'cheer' | 'talk';
  ph: number;
  drink?: boolean;
  hold?: 'cup' | 'banner';
  team?: 'gq' | 'es';
  /** Nombre del jugador (para los bocadillos). */
  name?: string;
  /** Internacional conocido: lleva el nombre encima y tiene retrato. */
  star?: Star;
  /** Nombre de pila, para que Pollo les hable. */
  first?: string;
}

interface Line { who: string; text: string; ap?: Appearance; kit?: Kit; ring?: boolean }
interface Beat { kind: 'go'; x: number; y: number }
interface Say { kind: 'say'; who: Actor; name: string; text: string }
/** Presentación de un internacional: retrato, nombre y club. */
interface Card { kind: 'card'; who: Actor }
type Step = Beat | Say | Card | { kind: 'wait'; t: number };
interface Bit { x: number; y: number; vx: number; vy: number; c: string; life: number }

const CONFETTI = ['#FF4FA3', '#FFFFFF', '#1E7F43', '#FFD54F', '#D9F99D'];
const THEME: StadiumTheme = {
  homeName: 'Gorilas', homeTla: 'GQJ', isCeferino: true,
  crowdColors: ['#FFFFFF', '#FF4FA3', '#FFFFFF', '#FF4FA3', '#1E7F43'], awayCrowdColors: ['#C8102E', '#F1BF00'],
  boards: ['AÚPA QUIJOTES', 'CEFERINO TORIBIO', 'GORILAS QUIJOTES', 'YUNCOS'], padColor: COLORS.pink,
};

export class Cine {
  t = 0;
  done = false;
  private d: CineData;
  private stadium: HTMLCanvasElement;
  private cam = { x: 0, y: 0 };
  private actors: Actor[] = [];
  private fans: Fan[] = [];
  private extras: Fan[] = [];
  private bits: Bit[] = [];
  private smoke: Smoke[] = [];
  private rnd = mulberry32(2027);
  private captain: Actor | null = null;
  private polloA: Actor | null = null;
  private emma: Actor | null = null;
  private lifted = false;
  // diálogo inferior (copa)
  private lines: Line[] = [];
  private li = -1;
  private lineT = 0;
  // guion del asado
  private steps: Step[] = [];
  private si = 0;
  private stepT = 0;
  private say: Say | null = null;
  private phase: 'scene' | 'talk' | 'card' | 'fade' | 'end' = 'scene';
  private phaseT = 0;
  private titleImg: HTMLCanvasElement | null = null;
  private emmaSprite: SpriteSet;

  constructor(d: CineData) {
    this.d = d;
    this.stadium = buildStadium(THEME);
    this.emmaSprite = makeSprite('coach-emma', COACH_LOOK as unknown as Appearance, COACH_KIT, false);
    if (d.kind === 'cup') this.setupCup();
    else this.setupAsado();
  }

  // ------------------------------------------------------------------ montaje

  private actor(p: Player | { appearance: Appearance; id: string }, kit: Kit, x: number, y: number, facing: 1 | -1 = 1): Actor {
    const sprite = makeSprite(spriteKey(p.id, kit, false), p.appearance, kit, false);
    const a: Actor = { sprite, x, y, tx: x, ty: y, speed: 6, facing, pose: 'stand', ph: this.rnd() * 6.28 };
    if ('name' in p && p.name) { a.name = displayName(p).toUpperCase(); a.first = p.nickname && p.nickname !== '-' ? p.nickname : p.name.split(' ')[0]; }
    this.actors.push(a);
    return a;
  }

  private setupCup() {
    const d = this.d;
    this.cam = { x: wx(50, 0) - VW / 2, y: 0 };
    this.fans = ceferinoFans(THEME, 77, 80);
    const xv = d.squad.slice(0, 15);
    const cap = xv[7] ?? xv[0];
    const rest = xv.filter((p) => p !== cap && p.id !== d.pollo?.id);
    // dos filas delante de la grada; entran corriendo por los dos lados
    const back = rest.slice(0, 7), front = rest.slice(7);
    back.forEach((p, i) => { const a = this.actor(p, d.gqjKit, i < 4 ? 36 : 64, 6.2); a.tx = 43.4 + i * 2.2; a.ty = 6.2; a.speed = 6 + this.rnd() * 2; });
    front.forEach((p, i) => { const a = this.actor(p, d.gqjKit, i < 3 ? 35 : 65, 9.4); a.tx = 44.5 + i * 2.2 + (i >= 3 ? 2.4 : 0); a.ty = 9.4; a.speed = 6 + this.rnd() * 2; });
    this.captain = this.actor(cap, d.gqjKit, 34, 11.6);
    this.captain.tx = 50; this.captain.ty = 11.6; this.captain.speed = 7;
    const pollo = d.pollo ?? POLLO_FAN;
    this.polloA = this.actor(pollo, d.gqjKit, 66, 12.2, -1);
    this.polloA.tx = 45.6; this.polloA.ty = 12.6; this.polloA.speed = 4.2; // Pollo llega el último: es delantero
    this.emma = this.actor({ id: 'coach-emma', appearance: COACH_LOOK as unknown as Appearance }, COACH_KIT, 66, 12.6, -1);
    this.emma.sprite = this.emmaSprite;
    this.emma.tx = 55.2; this.emma.ty = 12.8; this.emma.speed = 5;
    const champion = d.reason === 'champion';
    this.lines = [
      champion
        ? { who: 'EMMA', text: 'Chicos, dice la Federación que, como campeones, podemos jugar la fase de ascenso a División de Honor B.' }
        : { who: 'EMMA', text: '¡Ascenso! Si seguimos a este ritmo, en nada estamos jugando en División de Honor.' },
      { who: 'POLLO', text: '¿DH B? ¿Y luego DH? ¿Entrenar cuatro días a la semana, sin tercer tiempo y sin asado? ¡Ni de coña!' },
      { who: 'TODOS', text: '¡Que no, que no, que somos un equipo social!' },
      champion
        ? { who: 'EMMA', text: 'Pues renunciamos. Aquí se viene a jugar, al tercer tiempo y al asado.' }
        : { who: 'EMMA', text: 'Pues ya está: nos quedamos con el ascenso y con el asado. De aquí no nos mueve nadie.' },
      { who: '', text: 'RIIIING... RIIIING...', ring: true },
      { who: 'EMMA', text: '¿Sí? ... ¿De la Federación Española? ... ¿Que la Selección quiere venir a Yuncos a jugar contra nosotros?' },
      { who: 'POLLO', text: 'Diles que vengan, que les enseño yo lo que es una melé. Y que traigan chorizos, que aquí se paga a escote.' },
    ];
  }

  private setupAsado() {
    const d = this.d;
    this.cam = { x: 1090, y: 60 };
    const gq = d.squad.filter((p) => p.id !== d.pollo?.id).slice(0, 9);
    // los más conocidos (el capitán el primero), uno en cada corrillo; el resto, de relleno
    const known = STARS.map((s) => d.spain.find((p) => p.name === s.name));
    const others = d.spain.filter((p) => !starOf(p.name));
    const seat = (i: number) => known[i] ?? others.shift();
    const es = [seat(0), others.shift(), seat(1), others.shift(), others.shift(), seat(2), others.shift()];
    // tres corrillos mezclados: junto al bar, alrededor del asado y al fondo
    const G = (p: Player | undefined): [Player | undefined, 'gq'] => [p, 'gq'];
    const E = (p: Player | undefined): [Player | undefined, 'es'] => [p, 'es'];
    const groups: Array<{ x: number; y: number; who: Array<[Player | undefined, 'gq' | 'es']> }> = [
      { x: 109.5, y: 20.5, who: [G(gq[0]), E(es[0]), G(gq[1]), E(es[1])] },
      { x: 112.5, y: 34.5, who: [E(es[2]), G(gq[2]), E(es[3]), G(gq[3]), E(es[4])] },
      { x: 125.5, y: 27.5, who: [G(gq[4]), E(es[5]), G(gq[5]), E(es[6])] },
    ];
    const spots: Array<{ x: number; y: number }> = [];
    groups.forEach((g, gi) => {
      g.who.forEach(([p, team], i) => {
        if (!p) return;
        const n = g.who.length;
        const ang = (i / n) * Math.PI * 2 + gi;
        const x = g.x + Math.cos(ang) * 2.1, y = g.y + Math.sin(ang) * 3.2;
        const a = this.actor(p, team === 'gq' ? d.gqjKit : d.espKit, x, y, Math.cos(ang) > 0 ? -1 : 1);
        a.team = team;
        a.star = (team === 'es' && starOf(p.name)) || undefined;
        a.drink = !a.star && this.rnd() < 0.7;
        a.pose = 'talk';
      });
      spots.push({ x: g.x + (gi === 1 ? 3.6 : -3.4), y: g.y + 0.8 });
    });
    // el asador, la afición del tercer tiempo y Emma con una caña
    const skin = ['#F1C9A5', '#EDBE9C', '#C68C63'];
    this.extras = [
      { x: wx(114.6, 31), y: wy(31), skin: skin[0], shirt: COLORS.pink, hair: '#7A7A7A', pose: 'grill', face: 1, ph: 0 },
      { x: wx(119.5, 16.5), y: wy(16.5), skin: skin[1], shirt: '#FFFFFF', hair: '#2A1A10', pose: 'drink', face: 1, ph: 1 },
      { x: wx(104.5, 30), y: wy(30), skin: skin[2], shirt: '#1E7F43', hair: '#1A1A1A', pose: 'talk', face: 1, ph: 2 },
      { x: wx(106, 31.5), y: wy(31.5), skin: skin[0], shirt: '#C8102E', hair: '#C9A15A', pose: 'drink', face: -1, ph: 3 },
    ];
    this.emma = this.actor({ id: 'coach-emma', appearance: COACH_LOOK as unknown as Appearance }, COACH_KIT, 121.5, 36.5, -1);
    this.emma.sprite = this.emmaSprite;
    this.emma.drink = true;
    this.emma.pose = 'talk';
    const pollo = d.pollo ?? POLLO_FAN;
    this.polloA = this.actor(pollo, d.gqjKit, 103, 26, 1);
    this.polloA.speed = 3.4;
    this.polloA.drink = true;
    const P = this.polloA, EM = this.emma;
    // internacionales de verdad (convocatoria de España): a quién le habla Pollo y quién le contesta
    const esA = this.actors.filter((a) => a.team === 'es');
    const es1 = esA[0], es2 = esA[2] ?? esA[1], es3 = esA[5] ?? esA[esA.length - 1];
    const card = (a: Actor | undefined): Step[] => (a?.star ? [{ kind: 'card', who: a }] : []);
    const nm = (a: Actor | undefined) => (a?.star?.name.toUpperCase() ?? a?.name ?? 'CHAVAL');
    const anyGq = [...this.actors].reverse().find((a) => a.team === 'gq');
    const pl = (text: string): Say => ({ kind: 'say', who: P, name: 'POLLO', text });
    const result = d.won == null ? [] : d.won
      ? [pl('Y que conste que hoy os hemos ganado. Por algo será, ¿eh? Por algo será.')]
      : [pl('Hoy habéis ganado porque no me han sacado antes, que lo sepáis.')];
    this.steps = [
      { kind: 'wait', t: 1.2 },
      { kind: 'go', ...spots[0] },
      ...card(es1),
      pl(`Mira, ${es1?.first ?? 'chaval'}: lo que habéis hecho hoy en el campo lo hacía yo con cuarenta años y dos cañas.`),
      pl('Mucho gimnasio, mucho gimnasio... Un buen delantero no corre: llega.'),
      ...(es1 ? [{ kind: 'say', who: es1, name: nm(es1), text: '(¿Este señor no se cansa nunca?)' } as Say] : []),
      { kind: 'go', ...spots[1] },
      ...card(es2),
      pl('¿Sabéis que van a poner ferrocarril hasta Yuncos? Lo llevan diciendo desde que yo era cadete.'),
      pl('A la melé, a la melé, a la melé... ¡Eso es lo que os falta a vosotros!'),
      ...(es2 ? [{ kind: 'say', who: es2, name: nm(es2), text: 'Cuando quieras empujamos, Pollo. Pero primero, el chorizo.' } as Say] : []),
      ...result,
      { kind: 'say', who: EM, name: 'EMMA', text: 'Pollo, déjalos comer, que se les enfría el chorizo.' },
      { kind: 'go', ...spots[2] },
      ...card(es3),
      pl(`¿Profesionales? ${es3?.first ? es3.first + ', ' : ''}yo entreno con una pata de jamón y aquí me tenéis.`),
      ...(es3 ? [{ kind: 'say', who: es3, name: nm(es3), text: 'Con todo el respeto, Pollo: se nota.' } as Say] : []),
      pl('Si me llegan a convocar a mí, ahora mismo estabais jugando el Mundial. Y al zaguero... bueno, eso ya lo sabéis.'),
      ...(anyGq ? [{ kind: 'say', who: anyGq, name: anyGq.name ?? 'UN GORILA', text: 'Ya está otra vez...' } as Say] : []),
      pl('Bueno, ¿quién quiere otro choripán? ¡Y no me interrumpáis, que todavía no he terminado!'),
      { kind: 'wait', t: 1.4 },
    ];
  }

  // ------------------------------------------------------------------ bucle

  update(dt: number) {
    this.t += dt;
    this.phaseT += dt;
    for (const a of this.actors) this.move(a, dt);
    for (const b of this.bits) { b.life += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 40 * dt; b.vx *= 0.99; }
    this.bits = this.bits.filter((b) => b.life < 4 && b.y < VIEW_H + 4);
    if (this.d.kind === 'cup') this.updateCup(dt);
    else this.updateAsado(dt);
  }

  private move(a: Actor, dt: number) {
    const dx = a.tx - a.x, dy = a.ty - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.05) {
      const k = Math.min(1, (a.speed * dt) / dist);
      a.x += dx * k; a.y += dy * k;
      if (Math.abs(dx) > 0.05) a.facing = dx > 0 ? 1 : -1;
    }
  }

  private moving(a: Actor) { return Math.hypot(a.tx - a.x, a.ty - a.y) > 0.05; }

  private burst(n = 90) {
    for (let i = 0; i < n; i++) {
      this.bits.push({ x: this.rnd() * VIEW_W, y: -10 - this.rnd() * 60, vx: (this.rnd() - 0.5) * 60, vy: 10 + this.rnd() * 30, c: CONFETTI[Math.floor(this.rnd() * CONFETTI.length)], life: 0 });
    }
  }

  private updateCup(dt: number) {
    const cap = this.captain!;
    if (!this.lifted && this.t > 2.5 && !this.moving(cap)) {
      this.lifted = true;
      cap.hold = this.d.cup ? 'cup' : 'banner';
      for (const a of this.actors) a.pose = 'cheer';
      for (const f of this.fans) f.pose = 'cheer';
      this.burst(120);
      sfx.fanfare();
      sfx.cheer();
    }
    if (this.lifted && Math.floor(this.t * 2) !== Math.floor((this.t - dt) * 2) && this.t < 9) this.burst(14);
    // las caras hacia el capitán; Emma y Pollo, también
    if (this.lifted) for (const a of this.actors) if (a !== cap && !this.moving(a)) a.facing = a.x < cap.x ? 1 : -1;
    if (this.phase === 'scene' && this.t > 10.5) { this.phase = 'talk'; this.phaseT = 0; this.nextLine(); }
    if (this.phase === 'talk') {
      this.lineT += dt;
      const l = this.lines[this.li];
      if (l && this.lineT > Math.max(4.2, l.text.length * 0.065) + 2.2) this.nextLine();
    }
  }

  private nextLine() {
    this.li++;
    this.lineT = 0;
    if (this.li >= this.lines.length) { this.phase = 'card'; this.phaseT = 0; sfx.fanfare(); return; }
    const l = this.lines[this.li];
    if (l.ring) { sfx.dodge(); setTimeout(() => sfx.dodge(), 180); setTimeout(() => sfx.dodge(), 900); setTimeout(() => sfx.dodge(), 1080); }
    else sfx.click();
    if (l.who === 'TODOS') { for (const a of this.actors) a.pose = 'cheer'; sfx.cheer(); }
  }

  private updateAsado(dt: number) {
    // paneo suave hasta el asado
    this.cam.x = Math.min(WORLD_W - VW, 1090 + Math.min(1, this.t / 3.2) * 68);
    updateSmoke(this.smoke, wx(117, 30), wy(30), dt, () => this.rnd());
    if (this.phase === 'scene') {
      const st = this.steps[this.si];
      if (!st) { this.phase = 'fade'; this.phaseT = 0; return; }
      this.stepT += dt;
      if (st.kind === 'card') { if (this.stepT - dt <= 0) sfx.good(); if (this.stepT > 4.5) this.advance(); }
      else if (st.kind === 'wait') { if (this.stepT >= st.t) this.advance(); }
      else if (st.kind === 'go') {
        const P = this.polloA!;
        P.tx = st.x; P.ty = st.y; P.pose = 'stand';
        if (!this.moving(P) && this.stepT > 0.3) this.advance();
      } else {
        if (this.say !== st) { this.say = st; this.polloA!.pose = 'talk'; sfx.click(); }
        const P = this.polloA!;
        // mira al corrillo más cercano mientras habla
        const near = this.actors.filter((a) => a !== P).sort((a, b) => Math.hypot(a.x - P.x, a.y - P.y) - Math.hypot(b.x - P.x, b.y - P.y))[0];
        if (near && st.who === P) P.facing = near.x > P.x ? 1 : -1;
        if (this.stepT > Math.max(3.4, st.text.length * 0.06) + 1.2) this.advance();
      }
    } else if (this.phase === 'fade' && this.phaseT > 1.4) { this.phase = 'end'; this.phaseT = 0; sfx.fanfare(); }
  }

  private advance() { this.si++; this.stepT = 0; this.say = null; }

  /** Toque: adelanta el texto o pasa al siguiente; en la tarjeta final, termina. */
  tap() {
    if (this.d.kind === 'cup') {
      if (this.phase === 'scene') { if (this.t < 10.5) this.t = Math.max(this.t, this.lifted ? 10.51 : 2.6); return; }
      if (this.phase === 'talk') {
        const l = this.lines[this.li];
        const full = l ? this.lineT >= l.text.length / 40 : true;
        if (!full) this.lineT = 99; else this.nextLine();
        return;
      }
      if (this.phase === 'card' && this.phaseT > 0.6) this.done = true;
      return;
    }
    if (this.phase === 'scene') {
      const st = this.steps[this.si];
      if (st?.kind === 'say') { if (this.stepT < st.text.length / 40) this.stepT = 99; else this.advance(); }
      else if (st?.kind === 'go') { const P = this.polloA!; P.x = P.tx; P.y = P.ty; }
      else this.advance();
      return;
    }
    if (this.phase === 'end' && this.phaseT > 0.8) this.done = true;
  }

  // ------------------------------------------------------------------ dibujo

  render(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const cx = Math.round(this.cam.x), cy = Math.round(this.cam.y);
    ctx.save();
    ctx.scale(Z, Z);
    ctx.translate(-cx, -cy);
    ctx.drawImage(this.stadium, cx, cy, VW, VH, cx, cy, VW, VH);
    for (const f of this.fans) if (f.x > cx - 8 && f.x < cx + VW + 8) drawFan(ctx, f.x, f.y, f, this.t);
    type D = { d: number; draw: () => void };
    const list: D[] = [];
    if (this.d.kind === 'asado') {
      list.push({ d: wy(30), draw: () => drawBBQ(ctx, wx(117, 30), wy(30), this.t) });
      list.push({ d: wy(15), draw: () => drawBarHut(ctx, wx(122, 15), wy(15), this.t) });
      for (const f of this.extras) list.push({ d: f.y, draw: () => drawFan(ctx, f.x, f.y, f, this.t) });
    }
    for (const a of this.actors) list.push({ d: wy(a.y), draw: () => this.drawActor(ctx, a) });
    list.sort((p, q) => p.d - q.d);
    for (const it of list) it.draw();
    if (this.d.kind === 'asado') {
      for (const s of this.smoke) {
        const al = 0.35 * (1 - s.life / s.max);
        ctx.fillStyle = `rgba(210,210,210,${al.toFixed(3)})`;
        const r = Math.round(s.r);
        ctx.fillRect(Math.round(s.x - r), Math.round(s.y - r), r * 2, r * 2);
      }
      this.drawLights(ctx, cx, cy);
    }
    ctx.restore();

    if (this.d.kind === 'asado') {
      // luz de atardecer
      ctx.fillStyle = 'rgba(255,140,60,0.10)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    for (const b of this.bits) { ctx.fillStyle = b.c; ctx.fillRect(Math.round(b.x), Math.round(b.y), 2, 1); }

    if (this.d.kind === 'cup') this.renderCupUi(ctx);
    else this.renderAsadoUi(ctx);
  }

  private toView(x: number, y: number) {
    return { x: (wx(x, y) - this.cam.x) * Z, y: (wy(y) - this.cam.y) * Z };
  }

  private drawActor(ctx: CanvasRenderingContext2D, a: Actor) {
    const s = a.sprite;
    const sx = Math.round(wx(a.x, a.y)), sy = Math.round(wy(a.y));
    const frames = a.facing === 1 ? s.right : s.left;
    let f: number = FRAME.STAND, lift = 0;
    if (this.moving(a)) f = Math.floor(this.t * 9 + a.ph) % 2 ? FRAME.RUN1 : FRAME.RUN2;
    else if (a.pose === 'cheer') {
      const up = Math.sin(this.t * 7 + a.ph) > -0.2;
      f = up ? FRAME.CHEER : FRAME.STAND;
      lift = up && a.hold == null ? Math.round(Math.max(0, Math.sin(this.t * 7 + a.ph)) * 2) : 0;
    } else if (a.pose === 'talk') {
      // charla: de vez en cuando se ríen con los brazos arriba
      f = Math.sin(this.t * 1.7 + a.ph) > 0.93 ? FRAME.CHEER : FRAME.STAND;
    }
    if (a.hold) f = FRAME.CHEER;
    ellipse(ctx, sx, sy, 4, 1, 'rgba(0,0,0,0.3)');
    ctx.drawImage(frames[f], sx - Math.round(s.w / 2), sy - s.h + 1 - lift);
    const top = sy - s.h + 1 - lift;
    if (a.drink && f !== FRAME.CHEER) {
      const hx = sx + (a.facing === 1 ? 5 : -6);
      ctx.fillStyle = '#111'; ctx.fillRect(hx - 1, top + 7, 4, 5);
      ctx.fillStyle = '#F2B632'; ctx.fillRect(hx, top + 8, 2, 3);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(hx, top + 8, 2, 1);
    }
    if (a.hold === 'cup') this.drawCup(ctx, sx, top - 1 - Math.round(Math.max(0, Math.sin(this.t * 5)) * 2));
    if (a.hold === 'banner') this.drawBanner(ctx, sx, top - 1);
  }

  /** Copa dorada en pixel art (la base apoya en (x, baseY)). */
  private drawCup(ctx: CanvasRenderingContext2D, x: number, baseY: number) {
    const o = '#111', g = '#F2C230', gd = '#B8860B', hi = '#FFF4B0';
    ctx.fillStyle = o;
    ctx.fillRect(x - 5, baseY - 2, 10, 3); // peana
    ctx.fillRect(x - 2, baseY - 6, 4, 5); // pie
    ctx.fillRect(x - 6, baseY - 14, 12, 9); // copa
    ctx.fillRect(x - 8, baseY - 13, 3, 6); ctx.fillRect(x + 5, baseY - 13, 3, 6); // asas
    ctx.fillStyle = gd;
    ctx.fillRect(x - 4, baseY - 1, 8, 1);
    ctx.fillRect(x - 1, baseY - 5, 2, 4);
    ctx.fillStyle = g;
    ctx.fillRect(x - 5, baseY - 13, 10, 7);
    ctx.fillRect(x - 7, baseY - 12, 1, 4); ctx.fillRect(x + 6, baseY - 12, 1, 4);
    ctx.fillStyle = gd;
    ctx.fillRect(x - 5, baseY - 7, 10, 1);
    ctx.fillStyle = hi;
    ctx.fillRect(x - 4, baseY - 12, 1, 4);
    if (Math.floor(this.t * 4) % 3 === 0) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x + 2, baseY - 16, 1, 1); ctx.fillRect(x + 1, baseY - 17, 3, 1); ctx.fillRect(x + 2, baseY - 18, 1, 1); }
  }

  private drawBanner(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const s = '¡ASCENSO!';
    ctx.font = FONT; ctx.textBaseline = 'top';
    const w = Math.ceil(ctx.measureText(s).width) + 6, h = 10, x0 = Math.round(x - w / 2), y0 = y - h - 2;
    ctx.fillStyle = '#111'; ctx.fillRect(x0 - 1, y0 - 1, w + 2, h + 2);
    ctx.fillStyle = COLORS.pink; ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x0, y0 + h - 2, w, 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(s, Math.round(x - ctx.measureText(s).width / 2), y0);
  }

  /** Guirnalda de bombillas sobre el asado. */
  private drawLights(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const y0 = cy + 14;
    ctx.fillStyle = '#2A2A2A';
    for (let x = cx; x < cx + VW; x += 1) {
      const sag = Math.round(Math.sin(((x - cx) / 60) * Math.PI) * 4);
      ctx.fillRect(x, y0 + Math.abs(sag), 1, 1);
    }
    for (let i = 0, x = cx + 6; x < cx + VW; x += 12, i++) {
      const sag = Math.round(Math.abs(Math.sin(((x - cx) / 60) * Math.PI) * 4));
      const on = Math.sin(this.t * 2 + i) > -0.6;
      ctx.fillStyle = on ? ['#FFD54F', '#FF4FA3', '#D9F99D', '#FFFFFF'][i % 4] : '#5A4A2A';
      ctx.fillRect(x, y0 + sag + 1, 2, 2);
    }
  }

  private bigTitle(s: string, color: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    const m = c.getContext('2d')!;
    m.font = FONT_BIG;
    const w = Math.ceil(m.measureText(s).width) + 8;
    c.width = w; c.height = 24;
    const g = c.getContext('2d')!;
    textOutline(g, s, w / 2, 3, color, '#000', 'center', true);
    return c;
  }

  private renderCupUi(ctx: CanvasRenderingContext2D) {
    if (this.lifted) {
      if (!this.titleImg) this.titleImg = this.bigTitle(this.d.title, '#FFD54F');
      const k = Math.min(1, (this.t - 2.6) / 0.35);
      const img = this.titleImg;
      const sc = 2 * (k < 1 ? 0.6 + 0.4 * k : 1 + Math.max(0, Math.sin(this.t * 3)) * 0.04);
      const w = Math.round(img.width * sc), h = Math.round(img.height * sc);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, Math.round(VIEW_W / 2 - w / 2), 6, w, h);
      textOutline(ctx, this.d.sub, VIEW_W / 2, 58, '#FFFFFF', '#000', 'center', false);
    }
    // bocadillos durante la celebración
    if (this.phase === 'scene' && this.lifted) {
      if (this.t > 4.6 && this.t < 7.4 && this.polloA) {
        const p = this.toView(this.polloA.x, this.polloA.y);
        bubble(ctx, this.d.cup ? 'POLLO: ¡Trae esa copa, que esto lo he ganado yo solo!' : 'POLLO: ¡Esto es gracias a la melé, que lo sepa todo el mundo!', p.x, p.y - 40, 150, [], 'right');
      }
      if (this.t > 7.6 && this.t < 10.4 && this.emma) {
        const p = this.toView(this.emma.x, this.emma.y);
        bubble(ctx, 'EMMA: ¡Vamos, Gorilas! ¡Qué temporada, che!', p.x, p.y - 40, 150, [], 'left');
      }
    }
    if (this.phase === 'talk') this.renderDialog(ctx);
    if (this.phase === 'card') this.renderUnlockCard(ctx);
    if (this.phase === 'scene' && this.t > 1) text(ctx, 'TOCA PARA SEGUIR', VIEW_W - 6, VIEW_H - 12, 'rgba(255,255,255,0.75)', 'right');
  }

  private renderDialog(ctx: CanvasRenderingContext2D) {
    const l = this.lines[this.li];
    if (!l) return;
    const x = 14, y = 186, w = VIEW_W - 28, h = 74;
    ctx.fillStyle = '#000'; ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = 'rgba(12,12,18,0.95)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = COLORS.pink; ctx.fillRect(x, y, w, 2);
    // retrato del que habla
    let tx = x + 10;
    const sp = l.who === 'EMMA' ? this.emmaSprite : l.who === 'POLLO' ? this.polloA?.sprite : l.who === 'TODOS' ? this.captain?.sprite : null;
    if (sp) {
      ctx.imageSmoothingEnabled = false;
      const fr = l.who === 'TODOS' || Math.floor(this.t * 4) % 2 ? sp.right[l.who === 'TODOS' ? FRAME.CHEER : FRAME.STAND] : sp.right[FRAME.STAND];
      ctx.drawImage(fr, x + 8, y + 8, sp.w * 3, sp.h * 3);
      tx = x + 8 + sp.w * 3 + 10;
    }
    if (l.who) text(ctx, l.who, tx, y + 8, '#FFD54F');
    const shown = l.text.slice(0, Math.floor(this.lineT * 40));
    ctx.font = FONT;
    const maxW = x + w - tx - 10;
    const words = shown.split(' ');
    const rows: string[] = [];
    let cur = '';
    for (const wd of words) { const tt = cur ? cur + ' ' + wd : wd; if (ctx.measureText(tt).width > maxW && cur) { rows.push(cur); cur = wd; } else cur = tt; }
    if (cur) rows.push(cur);
    rows.forEach((r, i) => text(ctx, r, tx, y + (l.who ? 22 : 18) + i * 11, l.ring ? '#FFD54F' : '#FFFFFF'));
    if (shown.length >= l.text.length && Math.floor(this.t * 3) % 2) text(ctx, '>>', x + w - 16, y + h - 12, COLORS.pink);
  }

  private renderUnlockCard(ctx: CanvasRenderingContext2D) {
    const k = Math.min(1, this.phaseT / 0.4);
    ctx.fillStyle = `rgba(0,0,0,${(0.82 * k).toFixed(2)})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (k < 1) return;
    textOutline(ctx, '¡PARTIDO ESPECIAL DESBLOQUEADO!', VIEW_W / 2, 26, '#FFD54F', '#000', 'center', true);
    const { me, esp } = this.d.logos;
    ctx.imageSmoothingEnabled = false;
    const drawLogo = (img: HTMLImageElement, cx: number) => {
      if (!img.complete || !img.naturalWidth) return;
      const sc = Math.max(1, Math.floor(60 / Math.max(img.naturalWidth, img.naturalHeight)));
      const w = img.naturalWidth * sc, h = img.naturalHeight * sc;
      ctx.drawImage(img, Math.round(cx - w / 2), Math.round(118 - h / 2), w, h);
    };
    drawLogo(me, 140);
    drawLogo(esp, 340);
    textOutline(ctx, 'VS', VIEW_W / 2, 108, COLORS.pink, '#000', 'center', true);
    text(ctx, 'GORILAS QUIJOTES', 140, 158, '#FFFFFF', 'center');
    text(ctx, 'SELECCIÓN ESPAÑOLA', 340, 158, '#FFFFFF', 'center');
    text(ctx, `${this.d.special.venue.toUpperCase()} · ${this.d.special.date}`, VIEW_W / 2, 186, '#D9F99D', 'center');
    text(ctx, 'Y DESPUÉS, ASADO PARA TODOS', VIEW_W / 2, 200, '#FFD54F', 'center');
    if (this.phaseT > 0.6 && Math.floor(this.t * 2) % 2) text(ctx, 'TOCA PARA CONTINUAR', VIEW_W / 2, 236, '#FFFFFF', 'center');
  }

  private renderAsadoUi(ctx: CanvasRenderingContext2D) {
    if (this.t < 3.2) {
      const a = this.t < 2.6 ? 1 : 1 - (this.t - 2.6) / 0.6;
      ctx.globalAlpha = Math.max(0, a);
      textOutline(ctx, 'EL TERCER TIEMPO', VIEW_W / 2, 18, '#FFD54F', '#000', 'center', true);
      textOutline(ctx, `GORILAS ${this.d.score} ESPAÑA · ASADO EN EL CEFERINO`, VIEW_W / 2, 40, '#FFFFFF', '#000', 'center', false);
      ctx.globalAlpha = 1;
    }
    const st = this.say;
    if (this.phase === 'scene') {
      for (const a of this.actors) {
        if (!a.star || st?.who === a) continue;
        const p = this.toView(a.x, a.y);
        textOutline(ctx, a.star.name.toUpperCase(), p.x, p.y - a.sprite.h * Z - 9, '#FFD54F', '#000', 'center', false);
      }
      const cur = this.steps[this.si];
      if (cur?.kind === 'card') this.renderStar(ctx, cur.who.star!, this.toView(cur.who.x, cur.who.y).y > VIEW_H * 0.55);
    }
    if (this.phase === 'scene' && st) {
      const p = this.toView(st.who.x, st.who.y);
      const shown = st.text.slice(0, Math.max(1, Math.floor(this.stepT * 40)));
      bubble(ctx, `${st.name}: ${shown}`, Math.max(80, Math.min(VIEW_W - 80, p.x)), p.y - st.who.sprite.h * Z - 4, 190, []);
    }
    if (this.phase === 'scene' && this.t > 1) text(ctx, 'TOCA PARA SEGUIR', VIEW_W - 6, VIEW_H - 12, 'rgba(255,255,255,0.75)', 'right');
    if (this.phase === 'fade' || this.phase === 'end') {
      const k = this.phase === 'fade' ? Math.min(1, this.phaseT / 1.4) : 1;
      ctx.fillStyle = `rgba(0,0,0,${k.toFixed(2)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (this.phase === 'end') this.renderEnd(ctx);
  }

  /** Ficha de presentación: retrato grande, nombre, puesto y club. */
  private renderStar(ctx: CanvasRenderingContext2D, s: Star, top: boolean) {
    const k = Math.min(1, this.stepT / 0.25);
    const w = 330, h = PORTRAIT_H * 2 + 10, x = Math.round((VIEW_W - w) / 2 - (1 - k) * VIEW_W), y = top ? 8 : VIEW_H - h - 20; // sin tapar al presentado
    ctx.fillStyle = '#000'; ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = 'rgba(12,12,18,0.96)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = this.d.espKit.shirt; ctx.fillRect(x, y, w, 2);
    ctx.fillStyle = this.d.espKit.detail; ctx.fillRect(x, y + 2, w, 2);
    ctx.fillStyle = '#3E5C76'; ctx.fillRect(x + 6, y + 9, PORTRAIT_W * 2, PORTRAIT_H * 2 - 4);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(portrait(s, this.d.espKit.shirt, this.d.espKit.detail), 0, 0, PORTRAIT_W, PORTRAIT_H - 2, x + 6, y + 9, PORTRAIT_W * 2, PORTRAIT_H * 2 - 4);
    const tx = x + PORTRAIT_W * 2 + 18;
    textOutline(ctx, s.name.toUpperCase(), tx, y + 14, '#FFFFFF', '#000', 'left', true);
    text(ctx, s.role, tx, y + 42, '#FFD54F');
    text(ctx, s.club, tx, y + 57, '#D9F99D');
  }

  private renderEnd(ctx: CanvasRenderingContext2D) {
    if (!this.titleImg) this.titleImg = this.bigTitle('FIN DE LA CAMPAÑA', COLORS.pink);
    const img = this.titleImg;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, Math.round(VIEW_W / 2 - img.width), 14, img.width * 2, img.height * 2);
    text(ctx, 'GORILAS QUIJOTES · UN EQUIPO SOCIAL', VIEW_W / 2, 66, '#FFD54F', 'center');
    const rows = this.d.summary.slice(-8);
    rows.forEach((r, i) => text(ctx, r, VIEW_W / 2, 86 + i * 12, '#FFFFFF', 'center'));
    const yy = 86 + rows.length * 12 + 8;
    text(ctx, `SELECCIÓN ESPAÑOLA EN YUNCOS: GORILAS ${this.d.score} ESPAÑA`, VIEW_W / 2, yy, '#D9F99D', 'center');
    text(ctx, 'GRACIAS POR JUGAR. ¡AÚPA QUIJOTES!', VIEW_W / 2, yy + 16, COLORS.pink, 'center');
    if (this.phaseT > 0.8 && Math.floor(this.t * 2) % 2) text(ctx, 'TOCA PARA VOLVER', VIEW_W / 2, VIEW_H - 16, '#FFFFFF', 'center');
  }
}
