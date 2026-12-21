import { VIEW_H, VIEW_W, fitViewTo } from './constants';
import type { Match } from './Match';
import { sfx } from './audio';

const FIXED_STEP = 1000 / 60; // 60 Hz

/** Bucle principal con paso fijo y acumulador; render desacoplado vía requestAnimationFrame. */
export class GameHost {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  match: Match;
  private raf = 0;
  private lastTime: number | null = null;
  private accumulator = 0;
  private running = false;
  private cleanup: (() => void)[] = [];
  /** Píxeles reales por píxel del juego (entero: así ningún píxel ni letra sale deforme o vibra). */
  private k = 1;

  constructor(canvas: HTMLCanvasElement, match: Match) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.match = match;
    this.resize();
    this.bindInput();
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    this.cleanup.push(() => { window.removeEventListener('resize', onResize); window.removeEventListener('orientationchange', onResize); });
  }

  /**
   * El lienzo se dibuja a la resolución real de la pantalla (múltiplo entero de 480x270): las letras
   * se rasterizan nítidas y los sprites conservan píxeles todos iguales al moverse.
   */
  private resize() {
    const r = this.canvas.getBoundingClientRect();
    // la vista se ensancha hasta la proporción de la pantalla: sin bandas negras a los lados
    fitViewTo(r.width || window.innerWidth, r.height || window.innerHeight);
    const css = Math.min((r.width || window.innerWidth) / VIEW_W, (r.height || window.innerHeight) / VIEW_H);
    const k = Math.max(1, Math.min(5, Math.round(css * (window.devicePixelRatio || 1))));
    if (k === this.k && this.canvas.width === VIEW_W * k) return;
    this.k = k;
    this.canvas.width = VIEW_W * k;
    this.canvas.height = VIEW_H * k;
    this.ctx.imageSmoothingEnabled = false;
  }

  start() {
    this.running = true;
    // El origen es la hora del primer fotograma, no performance.now(): en equipos cargados (y en algunos navegadores)
    // el reloj de los fotogramas va por detrás y el partido se quedaba congelado al empezar.
    this.lastTime = null;
    this.accumulator = 0;
    const loop = (currentTime: number) => {
      if (!this.running) return;
      // se pide ya el fotograma siguiente: un error suelto no puede dejar el partido parado
      this.raf = requestAnimationFrame(loop);
      const frameTime = this.lastTime === null ? 0 : Math.max(0, Math.min(currentTime - this.lastTime, 250)); // acotado a 0-250 ms
      this.lastTime = currentTime;
      this.accumulator += frameTime;
      while (this.accumulator >= FIXED_STEP) {
        this.match.update(FIXED_STEP / 1000);
        this.accumulator -= FIXED_STEP;
      }
      this.ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
      this.match.render(this.ctx);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanup) c();
    this.cleanup = [];
  }

  /** Convierte coordenadas de cliente a la resolución lógica 480x270 (object-fit: contain). */
  private toLogical(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    const scale = Math.min(r.width / VIEW_W, r.height / VIEW_H);
    const w = VIEW_W * scale, h = VIEW_H * scale;
    const ox = r.left + (r.width - w) / 2, oy = r.top + (r.height - h) / 2;
    return { x: (clientX - ox) / scale, y: (clientY - oy) / scale };
  }

  private bindInput() {
    const c = this.canvas;
    // Multitáctil: cada dedo lleva su id (joystick con un pulgar y pases con el otro)
    const active = new Set<number>();
    const down = (e: PointerEvent) => {
      e.preventDefault();
      sfx.unlock();
      active.add(e.pointerId);
      try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const p = this.toLogical(e.clientX, e.clientY);
      this.match.pointerDown(p.x, p.y, e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!active.has(e.pointerId)) return;
      e.preventDefault();
      const p = this.toLogical(e.clientX, e.clientY);
      this.match.pointerMove(p.x, p.y, e.pointerId);
    };
    const up = (e: PointerEvent) => {
      if (!active.has(e.pointerId)) return;
      e.preventDefault();
      active.delete(e.pointerId);
      const p = this.toLogical(e.clientX, e.clientY);
      this.match.pointerUp(p.x, p.y, e.pointerId);
    };
    const kd = (e: KeyboardEvent) => { if (e.repeat) return; sfx.unlock(); this.match.key(e.code, true); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); };
    const ku = (e: KeyboardEvent) => this.match.key(e.code, false);
    const ctxMenu = (e: Event) => e.preventDefault();
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', ctxMenu);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.cleanup.push(() => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('contextmenu', ctxMenu);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    });
  }
}
