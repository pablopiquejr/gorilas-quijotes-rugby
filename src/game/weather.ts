import { HUD_H, PLAY_H, VIEW_W } from './constants';
import { mulberry32 } from './rng';

/** Tiempo del partido según la época del año (clima del centro peninsular). La nieve cae pero no cuaja. */
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'heat' | 'snow';

export interface WeatherFx {
  name: string;
  /** efecto en el juego, para enseñarlo en la previa */
  note: string;
  /** multiplicador de velocidad de los jugadores */
  speed: number;
  /** multiplicador de balones caídos en pases y recepciones */
  drop: number;
  /** multiplicador de los metros que se aguantan a tope en una carrera */
  breath: number;
}

export const WEATHER_FX: Record<WeatherKind, WeatherFx> = {
  clear: { name: 'Despejado', note: 'Buen día para jugar a la mano', speed: 1, drop: 1, breath: 1 },
  cloudy: { name: 'Nublado', note: 'Sin efectos', speed: 1, drop: 1, breath: 1 },
  rain: { name: 'Lluvia', note: 'Balón resbaladizo: más pases y recepciones fallidas', speed: 0.96, drop: 1.7, breath: 1 },
  heat: { name: 'Calor', note: 'Los jugadores se ahogan antes en las carreras largas', speed: 1, drop: 1, breath: 0.7 },
  snow: { name: 'Nieve', note: 'Campo frío y lento; el balón quema en las manos', speed: 0.93, drop: 1.35, breath: 0.9 },
};

/** Previsión determinista para un partido (misma fecha y semilla => mismo tiempo en la previa y en el campo). */
export function weatherFor(date: string | null | undefined, seed: number): WeatherKind {
  const month = date ? Number(date.slice(5, 7)) : 10;
  const r = mulberry32(seed)();
  // probabilidades acumuladas por mes: [nieve, lluvia, calor, nublado] y el resto despejado
  const P: Record<number, [number, number, number, number]> = {
    1: [0.14, 0.22, 0, 0.3], 2: [0.1, 0.25, 0, 0.28], 3: [0.03, 0.3, 0, 0.27], 4: [0, 0.32, 0.03, 0.25],
    5: [0, 0.25, 0.18, 0.2], 6: [0, 0.08, 0.6, 0.1], 7: [0, 0.04, 0.85, 0.05], 8: [0, 0.06, 0.8, 0.06],
    9: [0, 0.12, 0.45, 0.15], 10: [0, 0.3, 0.1, 0.25], 11: [0.02, 0.35, 0, 0.3], 12: [0.12, 0.25, 0, 0.3],
  };
  const [sn, rn, ht, cl] = P[month] || P[10];
  if (r < sn) return 'snow';
  if (r < sn + rn) return 'rain';
  if (r < sn + rn + ht) return 'heat';
  if (r < sn + rn + ht + cl) return 'cloudy';
  return 'clear';
}

interface Particle { x: number; y: number; v: number; ph: number }

/** Partículas y tinte en pantalla (se dibujan sobre el campo, bajo el HUD). */
export class WeatherLayer {
  kind: WeatherKind;
  private parts: Particle[] = [];
  private t = 0;
  constructor(kind: WeatherKind, seed: number) {
    this.kind = kind;
    const rnd = mulberry32(seed ^ 0x5eed);
    const n = kind === 'rain' ? 140 : kind === 'snow' ? 90 : 0;
    for (let i = 0; i < n; i++) this.parts.push({ x: rnd() * VIEW_W, y: HUD_H + rnd() * PLAY_H, v: 0.7 + rnd() * 0.6, ph: rnd() * 6.28 });
  }

  update(dt: number) {
    this.t += dt;
    if (this.kind === 'rain') {
      for (const p of this.parts) {
        p.y += 330 * p.v * dt; p.x -= 60 * p.v * dt;
        if (p.y > HUD_H + PLAY_H) { p.y = HUD_H - 6; p.x = Math.random() * (VIEW_W + 60); }
        if (p.x < -4) p.x += VIEW_W + 8;
      }
    } else if (this.kind === 'snow') {
      for (const p of this.parts) {
        p.y += 26 * p.v * dt; p.x += Math.sin(this.t * 1.3 + p.ph) * 12 * dt;
        // no cuaja: al llegar abajo se funde y vuelve a caer
        if (p.y > HUD_H + PLAY_H) { p.y = HUD_H - 2; p.x = Math.random() * VIEW_W; }
      }
    }
  }

  render(ctx: CanvasRenderingContext2D) {
    const k = this.kind;
    if (k === 'cloudy') { ctx.fillStyle = 'rgba(60,70,90,0.13)'; ctx.fillRect(0, HUD_H, VIEW_W, PLAY_H); return; }
    if (k === 'heat') {
      ctx.fillStyle = 'rgba(255,170,40,0.10)'; ctx.fillRect(0, HUD_H, VIEW_W, PLAY_H);
      // reverberación del calor
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let i = 0; i < 6; i++) {
        const y = HUD_H + 20 + i * 40 + Math.sin(this.t * 1.5 + i) * 4;
        for (let x = 0; x < VIEW_W; x += 12) ctx.fillRect(x + Math.round(Math.sin(this.t * 3 + x * 0.05 + i) * 3), Math.round(y), 8, 1);
      }
      return;
    }
    if (k === 'rain') {
      ctx.fillStyle = 'rgba(30,45,80,0.20)'; ctx.fillRect(0, HUD_H, VIEW_W, PLAY_H);
      ctx.fillStyle = 'rgba(190,215,255,0.55)';
      for (const p of this.parts) {
        const x = Math.round(p.x), y = Math.round(p.y);
        ctx.fillRect(x, y, 1, 2); ctx.fillRect(x - 1, y + 2, 1, 2); ctx.fillRect(x - 1, y + 4, 1, 1);
      }
      return;
    }
    if (k === 'snow') {
      ctx.fillStyle = 'rgba(200,220,255,0.12)'; ctx.fillRect(0, HUD_H, VIEW_W, PLAY_H);
      for (const p of this.parts) {
        ctx.fillStyle = p.v > 1 ? '#FFFFFF' : 'rgba(255,255,255,0.75)';
        const s = p.v > 1.05 ? 2 : 1;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s);
      }
    }
  }
}

/** Icono pixel del tiempo para el marcador (10x8). */
export function drawWeatherIcon(ctx: CanvasRenderingContext2D, k: WeatherKind, x: number, y: number, t: number) {
  const r = (c: string, a: number, b: number, w: number, h: number) => { ctx.fillStyle = c; ctx.fillRect(x + a, y + b, w, h); };
  if (k === 'clear' || k === 'heat') {
    const c = k === 'heat' ? '#FF8A1F' : '#FFD54F';
    r(c, 3, 2, 4, 4); r(c, 4, 0, 2, 1); r(c, 4, 7, 2, 1); r(c, 1, 3, 1, 2); r(c, 8, 3, 1, 2);
    return;
  }
  r('#C9CED8', 1, 2, 8, 3); r('#C9CED8', 3, 1, 4, 1);
  if (k === 'rain') { const o = Math.floor(t * 4) % 2; r('#7FC8FF', 2, 6 + o, 1, 1); r('#7FC8FF', 5, 6 + (1 - o), 1, 1); r('#7FC8FF', 7, 6 + o, 1, 1); }
  if (k === 'snow') { r('#FFFFFF', 2, 6, 1, 1); r('#FFFFFF', 5, 7, 1, 1); r('#FFFFFF', 7, 6, 1, 1); }
}
