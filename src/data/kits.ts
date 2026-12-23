import type { Kit } from './types';

/** Distancia entre dos colores (#RRGGBB) en RGB. */
export function kitColorDist(a: string, b: string) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const d = (s: number) => ((pa >> s) & 255) - ((pb >> s) & 255);
  return Math.sqrt(d(16) ** 2 + d(8) ** 2 + d(0) ** 2);
}

const shadeHex = (c: string, k: number) => {
  const n = parseInt(c.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
};

/**
 * ¿Se confunden las dos equipaciones en el campo? Los muñecos son pequeños: no basta con que la camiseta sea distinta.
 * Si comparten pantalón (casi siempre el blanco) y la franja de uno se parece a la camiseta o a la franja del otro, a
 * cierta distancia se ven iguales.
 */
export function kitsClash(user: Kit, opp: Kit): boolean {
  if (kitColorDist(user.shirt, opp.shirt) < 140) return true;
  if (kitColorDist(user.shorts, opp.shorts) < 90) {
    return kitColorDist(opp.detail, user.shirt) < 140 || kitColorDist(opp.shirt, user.detail) < 120 || kitColorDist(opp.detail, user.detail) < 120;
  }
  return false;
}

/** Colores de reserva para la equipación de cambio (lisos y fáciles de distinguir). */
const SPARE = ['#1B2A5E', '#111111', '#F07D1A', '#F7E000', '#5B2A86', '#C8102E', '#1E5B32', '#4A90C2'];

/**
 * Equipación del rival para este partido: la suya, salvo que se confunda con la nuestra. Entonces juega con una de
 * cambio lisa (camiseta, pantalón y medias del mismo color, franja algo más oscura, sin blanco): la de su color si se
 * distingue bien de todos los nuestros y, si no, la de reserva que más se aleje.
 */
export function matchOppKit(user: Kit, opp: Kit, oppAway?: Kit): Kit {
  return kitsClash(user, opp) ? spareKit(user, opp, oppAway) : opp;
}

/** Equipación de cambio del rival contra la nuestra: lisa, de su color si se distingue bien y, si no, de reserva. */
export function spareKit(user: Kit, opp: Kit, oppAway?: Kit): Kit {
  // la franja nuestra ocupa poco: cuenta algo menos que la camiseta y el pantalón
  const far = (c: string) => Math.min(kitColorDist(user.shirt, c), kitColorDist(user.shorts, c), kitColorDist(user.detail, c) + 30);
  const own = [opp.shirt, opp.detail, oppAway?.shirt, oppAway?.detail].filter((c): c is string => !!c && kitColorDist(c, '#FFFFFF') > 90);
  const pick = own.find((c) => far(c) >= 130) ?? [...SPARE].sort((a, b) => far(b) - far(a))[0];
  const dark = kitColorDist(pick, '#000000') < 90;
  return { shirt: pick, detail: dark ? '#3A3A3A' : shadeHex(pick, 0.62), shorts: pick, socks: pick };
}
