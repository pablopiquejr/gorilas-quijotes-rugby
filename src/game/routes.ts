import type { Match } from './Match';
import { arrow } from './render/draw';
import { isPodPlay, type PlayCall } from './plays';

type P = { x: number; y: number };

/** Recorrido de un jugador en una jugada: 'ball' = quien la acaba recibiendo, 'decoy' = señuelo, 'run' = los demás. */
export interface Route { n: number; pts: P[]; role: 'ball' | 'run' | 'decoy'; pod: boolean }

export interface RouteFrom {
  /** Sitio del que sale cada tres cuartos (por su número) o null si no está. */
  at: (n: number) => P | null;
  /** Tripleta que juega (punta, interior y el de fuera). */
  pod?: { tip: P; inside: P | null; outside: P | null } | null;
  /** Lado abierto. */
  side: 1 | -1;
}

/** Colores de las flechas: dorado quien la acaba recibiendo, blanco el señuelo, verde la línea y rosa la tripleta. */
export const ROUTE = { ball: '#FFD54F', decoy: '#FFFFFF', line: '#A8FF8F', pod: '#FF9AD0' };

/**
 * Por dónde va a ir cada jugador en una jugada (en metros, desde su sitio). Son los mismos recorridos que
 * luego hacen de verdad en el juego (OpenPlay.playSpot).
 */
export function playRoutes(call: PlayCall, f: RouteFrom): Route[] {
  const s = f.side;
  const pod = isPodPlay(call);
  const out: Route[] = [];
  /** Desde `from`, por puntos relativos (adelante, hacia fuera). */
  const run = (n: number, from: P | null | undefined, role: Route['role'], ...steps: [number, number][]) => {
    if (from) out.push({ n, role, pod, pts: [from, ...steps.map(([dx, dy]) => ({ x: from.x + dx, y: from.y + dy * s }))] });
  };
  /** Desde `from` hasta puntos medidos desde otro jugador (`ref`). */
  const near = (n: number, from: P | null, ref: P | null, role: Route['role'], ...steps: [number, number][]) => {
    if (from && ref) out.push({ n, role, pod, pts: [from, ...steps.map(([dx, dy]) => ({ x: ref.x + dx, y: ref.y + dy * s }))] });
  };
  const p10 = f.at(10), p12 = f.at(12), p13 = f.at(13), p15 = f.at(15);
  const wings = [f.at(14), f.at(11)].filter((w): w is P => !!w).sort((a, b) => (b.y - a.y) * s);
  switch (call) {
    case 'rojo':
      run(0, f.pod?.tip, 'run', [2.8, 0]);
      run(0, f.pod?.outside, 'ball', [2, -0.8], [4.8, -2.4]); // se lanza hacia dentro y la recibe de la punta
      break;
    case 'negro':
      run(0, f.pod?.tip, 'run', [2.8, 0]);
      run(0, f.pod?.outside, 'decoy', [2, -0.8], [4.8, -2.4]); // la misma carrera, pero de señuelo
      run(10, p10, 'ball', [2.4, 0]); // detrás de la punta
      break;
    case 'fuenlabrada':
      run(10, p10, 'run', [2.6, 0]);
      run(0, f.pod?.tip, 'ball', [5, 0]);
      run(0, f.pod?.inside, 'run', [3.6, 0]);
      run(0, f.pod?.outside, 'run', [4, 0]);
      break;
    case 'heineken':
      run(10, p10, 'run', [3, 0]);
      run(12, p12, 'run', [3.4, 0.5]);
      run(13, p13, 'run', [3.8, 0.8]);
      run(14, wings[0], 'ball', [5.5, 0]);
      break;
    case 'cruz':
      // el 10 se la da al 12, que se lanza hacia dentro; el 10 se redobla por su espalda y se la devuelve; luego, al 13
      run(12, p12, 'run', [3, 0], [5.4, -2.5]);
      if (p10 && p12) out.push({ n: 10, role: 'ball', pod, pts: [p10, { x: p10.x + 2.4, y: p10.y }, { x: p12.x + 2.6, y: p12.y + 0.4 * s }, { x: p12.x + 5, y: p12.y + 2.6 * s }] });
      run(13, p13, 'run', [4.2, -2]);
      run(14, wings[0], 'run', [3.8, 0]);
      break;
    case 'sombra':
      // el 13 corre recto un poco y luego se lanza en curva (banana) hasta las manos del 10, como si fuera a quitarle el
      // balón (señuelo); el 12, hondo, detrás de él, la recibe por su espalda
      run(10, p10, 'run', [2.6, 0]);
      if (p13 && p10) {
        const a = { x: p13.x + 2.2, y: p13.y }, b = { x: p13.x + 3.8, y: p13.y - 1.2 * s };
        out.push({ n: 13, role: 'decoy', pod, pts: [p13, a, b, { x: p10.x + 3.4, y: p10.y + 3.4 * s }, { x: p10.x + 4.4, y: p10.y + 1.8 * s }] });
      }
      near(12, p12, p10, 'ball', [-1.4, 6.8], [3.4, 7.2]);
      break;
    case 'zaguero':
      run(10, p10, 'run', [2.6, 0]);
      run(12, p12, 'run', [3, 0]);
      run(13, p13, 'run', [3.2, 0.8]);
      if (p12 && p13 && p15) out.push({ n: 15, role: 'ball', pod, pts: [p15, { x: Math.max(p12.x, p13.x) + 4, y: (p12.y + p13.y) / 2 }] });
      break;
  }
  return out;
}

/** Dibuja las flechas en el suelo (por debajo de los jugadores). */
export function drawRoutes(ctx: CanvasRenderingContext2D, m: Match, routes: Route[]) {
  for (const r of routes) {
    const pts = r.pts.map((p) => { const q = m.toScreen(p.x, p.y); return { x: q.sx, y: q.sy }; });
    // sale un poco por delante de los pies del jugador
    pts[0].x += 5;
    arrow(ctx, pts, r.role === 'run' ? (r.pod ? ROUTE.pod : ROUTE.line) : ROUTE[r.role], m.t * 9);
  }
}
