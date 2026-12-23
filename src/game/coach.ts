import type { Match } from './Match';
import type { AttrKey, Player } from '../data/types';
import { POSITIONS, displayName, playerAverage } from '../data/positions';

/**
 * Charla de Emma en el descanso: analiza lo que ha hecho el usuario de verdad en la 1ª parte
 * (pases, metros, patadas, rucks, disciplina, defensa y fases estáticas) y da consejos.
 */
export interface CoachTalk { good: string[]; bad: string[]; intro: string; rival: string[]; players: string[] }

export function coachTalk(m: Match): CoachTalk {
  const L = m.log, S = m.stats;
  const good: { w: number; t: string }[] = [];
  const bad: { w: number; t: string }[] = [];
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

  // --- Manos
  const lost = L.passDrops + L.intercepts;
  if (L.passes >= 5 && lost / L.passes > 0.14) {
    bad.push({ w: 9, t: `Estás tirando malos pases: ${lost} de ${L.passes} acabaron en avant o interceptados (${pct(lost, L.passes)} %). Pasá más corto y al que no tiene un rival encima.` });
  } else if (L.passes >= 8 && lost <= 1) {
    good.push({ w: 6, t: `Muy buenas manos: ${L.passes} pases y casi ninguno al suelo. Así se mueve la pelota.` });
  }
  if (L.forwardPasses >= 2) bad.push({ w: 7, t: `${L.forwardPasses} pases adelantados. La pelota siempre para atrás, che: esperá a que el apoyo se ponga detrás tuyo.` });
  if (L.handling >= 2) bad.push({ w: 5, t: `Se nos caen las recepciones (${L.handling} avants). Ojo con las patadas altas, que hay que asegurar.` });
  if (L.carries >= 8 && L.passes < L.carries * 0.35) {
    bad.push({ w: 6, t: 'Estás jugando muy individual: casi siempre te la quedás. Abrí el juego, que en las alas hay espacio.' });
  }

  // --- Avance
  const perCarry = L.carries > 0 ? S.metres / L.carries : 0;
  if (L.carries >= 5 && perCarry < 3) {
    bad.push({ w: 8, t: `No estamos avanzando: ${Math.round(S.metres)} m en toda la parte (${perCarry.toFixed(1)} por carrera). Buscá los huecos, usá la finta y no te metas siempre contra el placador.` });
  } else if (L.carries >= 5 && perCarry >= 6) {
    good.push({ w: 7, t: `Estamos ganando la línea de ventaja: ${Math.round(S.metres)} m, ${perCarry.toFixed(1)} por carrera.` });
  }
  if (L.bigGains >= 2) good.push({ w: 6, t: `${L.bigGains} rupturas de más de 15 metros. Cuando rompés, aguantá la pelota y buscá el apoyo.` });
  if (L.brokenTackles + L.dodges >= 4) good.push({ w: 4, t: `Rompés placajes (${L.brokenTackles}) y fintás bien (${L.dodges}). Seguí atacando el hombro del defensor.` });

  // --- Patadas
  if (L.kicks === 0 && L.tackledOwnHalf >= 4) {
    bad.push({ w: 7, t: `Te placaron ${L.tackledOwnHalf} veces en nuestro campo y no pateaste ni una. Desde tu campo, patada larga y a defender arriba.` });
  } else if (L.kicks >= 4 && perCarry >= 4) {
    bad.push({ w: 5, t: `Demasiadas patadas (${L.kicks}): estamos regalando la pelota cuando con la mano avanzamos bien.` });
  } else if (L.kicks >= 2 && L.kickMetres / L.kicks < 18) {
    bad.push({ w: 5, t: `Las patadas son muy cortas (${Math.round(L.kickMetres / L.kicks)} m de media). Si pateás, que sea lejos o a buscar la touch.` });
  } else if (L.kicks >= 1 && L.kickMetres / L.kicks >= 28) {
    good.push({ w: 4, t: `Buen juego al pie: ${Math.round(L.kickMetres / L.kicks)} m de media por patada.` });
  }

  // --- Rucks y disciplina
  if (L.rucksLost >= 2) bad.push({ w: 8, t: `Perdimos ${L.rucksLost} rucks. Cuando caigas, tocá rápido y sin parar: hay que llegar antes que ellos.` });
  else if (L.rucksWon >= 5 && L.rucksLost === 0) good.push({ w: 6, t: `Rucks impecables: ${L.rucksWon} ganados y ninguno perdido.` });
  if (L.penaltiesConceded >= 2) bad.push({ w: 6, t: `${L.penaltiesConceded} golpes en contra. Disciplina, che: no regalemos puntos.` });

  // --- Defensa
  const tk = S.tacklesMade + L.tacklesMissed;
  if (L.tacklesMissed >= 3) {
    bad.push({ w: 8, t: `Fallamos ${L.tacklesMissed} placajes de ${tk}. Tocá cuando el anillo esté justo en el centro, ni antes ni después.` });
  } else if (S.tacklesMade >= 5 && L.tacklesMissed <= 1) {
    good.push({ w: 6, t: `La defensa está sólida: ${S.tacklesMade} placajes y ${L.tacklesMissed} fallados.` });
  }
  if (S.turnoversWon >= 2) good.push({ w: 5, t: `${S.turnoversWon} balones robados. Así se defiende, presionando.` });
  if (L.defenceT > L.attackT * 1.8 && L.defenceT > 40) bad.push({ w: 5, t: 'Estamos defendiendo casi todo el rato. Hay que cuidar la pelota para tenerla más.' });

  // --- Fases estáticas
  if (S.scrumsLost >= 2 && S.scrumsLost > S.scrumsWon) bad.push({ w: 5, t: `Perdemos las melés (${S.scrumsWon}-${S.scrumsLost}). Empujá en el momento justo, todos juntos.` });
  else if (S.scrumsWon >= 2 && S.scrumsLost === 0) good.push({ w: 4, t: 'La melé es nuestra. Ahí les estamos ganando.' });
  if (S.lineoutsLost >= 2) bad.push({ w: 5, t: `Se nos van los touch (${S.lineoutsWon}-${S.lineoutsLost}). Lanzá al saltador que esté libre.` });

  // --- Marcador
  const diff = m.score[0] - m.score[1];
  let intro: string;
  if (diff >= 8) intro = 'Muy bien, muchachos. Vamos arriba, pero esto no está cerrado: nada de relajarse.';
  else if (diff > 0) intro = 'Vamos ganando por poco. Hay que seguir igual de concentrados.';
  else if (diff === 0) intro = 'Partido parejo. Los detalles lo van a decidir.';
  else if (diff >= -7) intro = 'Vamos abajo por poco, se puede dar vuelta. Escuchen:';
  else intro = 'Así no, muchachos. Hay que reaccionar ya. Escuchen bien:';

  if (!good.length) good.push({ w: 0, t: 'Actitud y ganas no faltan. Ahora hay que convertirlo en juego.' });
  if (!bad.length) bad.push({ w: 0, t: 'Poco que corregir. Seguí con el mismo plan y que no baje la intensidad.' });
  const top = (a: { w: number; t: string }[]) => a.sort((x, y) => y.w - x.w).slice(0, 3).map((x) => x.t);
  // --- Nuestros jugadores, por lo que han hecho de verdad
  const players: string[] = [];
  const carries = Object.entries(S.carries).sort((a, b) => b[1] - a[1]);
  if (carries[0] && carries[0][1] >= 10) players.push(`${carries[0][0]} es nuestro mejor portador: ${Math.round(carries[0][1])} m. Buscalo cuando haya que ganar la línea.`);
  const drop = Object.entries(L.dropsBy).sort((a, b) => b[1] - a[1])[0];
  if (drop && drop[1] >= 2) players.push(`A ${drop[0]} se le cae la pelota (${drop[1]} avants). No lo cargues de pases difíciles.`);
  const miss = Object.entries(L.missedBy).sort((a, b) => b[1] - a[1])[0];
  if (miss && miss[1] >= 2) players.push(`${miss[0]} falló ${miss[1]} placajes. Que lo ayuden por dentro.`);

  return { intro, good: top(good), bad: top(bad), rival: rivalReport(m.cfg.oppXV, m.cfg.userXV), players };
}

// ---------------------------------------------------------------------------
// Informe del rival: solo Emma conoce las estadísticas del otro equipo.
const STRONG: Record<AttrKey, [string, string]> = {
  speed: ['es rapidísimo', 'no le dejes espacio, placaje antes de que arranque'],
  passing: ['reparte muy bien', 'presioná a su apertura para que no la mueva'],
  tackling: ['placa muy duro', 'no ataques por su canal'],
  stamina: ['no se cansa nunca', 'va a estar en todos los rucks'],
  kicking: ['patea muy bien', 'no le regales golpes cerca de palos'],
  catching: ['es muy seguro en el aire', 'no le patees alto a él'],
  scrum: ['empuja una barbaridad en la melé', 'cuidado con las melés'],
  lineout: ['domina el touch', 'en touch, lanzá lejos de él'],
  strength: ['es muy fuerte', 'placaje doble para pararlo'],
};
const posName = (i: number) => POSITIONS[i] || 'jugador';
const avgOf = (xs: Player[], f: (p: Player) => number) => (xs.length ? xs.reduce((t, p) => t + f(p), 0) / xs.length : 0);

export function rivalReport(opp: Player[], mine: Player[]): string[] {
  const out: string[] = [];
  if (opp.length < 15) return out;
  // sus dos mejores jugadores y en qué destacan
  const ranked = opp.map((p, i) => ({ p, i })).sort((a, b) => playerAverage(b.p) - playerAverage(a.p));
  const used = new Set<AttrKey>();
  for (const { p, i } of ranked.slice(0, 2)) {
    const k = (Object.keys(p.attributes) as AttrKey[]).filter((x) => !used.has(x)).sort((a, b) => p.attributes[b] - p.attributes[a])[0];
    used.add(k);
    const [what, how] = STRONG[k];
    out.push(`Ojo con ${displayName(p)}, su ${posName(i).toLowerCase()}: ${what}. ${how[0].toUpperCase() + how.slice(1)}.`);
  }
  // puntos débiles: quien peor placa en su línea de tres cuartos y quien peor recibe atrás
  const backs = opp.map((p, i) => ({ p, i })).filter((x) => x.i >= 8);
  const softT = [...backs].sort((a, b) => a.p.attributes.tackling - b.p.attributes.tackling)[0];
  // (las debilidades, por puesto y dorsal: se ve en el campo sin tener que saberse sus nombres)
  if (softT && softT.p.attributes.tackling <= 6) out.push(`Su ${posName(softT.i).toLowerCase()}, el ${softT.i + 1}, placa mal: atacá por su canal.`);
  const back3 = backs.filter((x) => [10, 13, 14].includes(x.i));
  const softC = [...back3].sort((a, b) => a.p.attributes.catching - b.p.attributes.catching)[0];
  if (softC && softC.p.attributes.catching <= 6) out.push(`Su ${posName(softC.i).toLowerCase()}, el ${softC.i + 1}, recibe mal en el aire: patadas altas a buscarlo.`);
  // comparación de bloques
  const pack = (xs: Player[]) => avgOf(xs.slice(0, 8), (p) => (p.attributes.scrum + p.attributes.strength) / 2);
  const pace = (xs: Player[]) => avgOf(xs.slice(8), (p) => p.attributes.speed);
  const lo = (xs: Player[]) => avgOf(xs.slice(0, 8), (p) => p.attributes.lineout);
  const dp = pack(mine) - pack(opp), ds = pace(mine) - pace(opp), dl = lo(mine) - lo(opp);
  if (dp >= 0.5) out.push('Nuestra delantera es más fuerte: en los golpes pedí melé o touch y a empujar.');
  else if (dp <= -0.5) out.push('Su delantera pesa más: evitá las melés y mové la pelota rápido.');
  if (ds >= 0.5) out.push('Somos más rápidos fuera: abrí el juego a las alas.');
  else if (ds <= -0.5) out.push('Sus tres cuartos corren más: no la abras tanto, jugá cerca del ruck y con patadas a la espalda.');
  if (dl <= -0.6) out.push('En el touch nos superan: lanzá corto y rápido.');
  return out.slice(0, 5);
}

/** Valoración de Emma de la dificultad del rival (sin números: el jugador no ve sus estadísticas). */
export function rivalVerdict(level: number, gap = 0): string {
  // con lo que suma su categoría por detrás (selecciones y All Star hasta 13, clubes de 2ª y 1ª algo más que su nivel)
  const all = level + gap;
  if (all >= 12) return 'Son de otra categoría: a placar todo lo que se mueva y a disfrutar';
  if (all >= 10.5) return 'Muy superiores: hace falta el partido de nuestra vida';
  if (level >= 9) return 'Rival muy duro, de lo mejor de la liga';
  if (level >= 7.5) return 'Rival fuerte: hay que estar finos';
  if (level >= 6) return 'Partido parejo';
  if (level >= 4.5) return 'Rival asequible si hacemos lo nuestro';
  if (level <= 1) return 'No hay color: a jugar bonito y sin lesiones';
  return 'Rival flojo: ni un regalo, a ganar con bonus';
}
