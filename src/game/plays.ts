/**
 * Jugadas del ataque. Los Gorilas Quijotes usan sus nombres de siempre; el resto de equipos, unos genéricos parecidos.
 *
 * Tripleta (delanteros):
 *  - rojo:     tripleta de delanteros: la punta carga o se la da al gordo de fuera (genérico: TRIPLETA).
 *  - negro:    la punta de la tripleta se la da por detrás al 3/4 que tiene en la sombra (el 10).
 * Línea (tres cuartos):
 *  - heineken: jugar a la mano: el balón va de mano en mano por la línea (10, 12, 13 y ala). Es la de serie.
 *  - cruz:     cruce: el portador tira hacia fuera y el siguiente se cruza por detrás hacia dentro y recibe. Tras ruck,
 *              entre el 10 y el 12; en melé y touch, entre los dos centros (el 10 la da al 12 y el 13 se cruza con él).
 *  - sombra:   el 13 se lanza por delante del 12 (señuelo) y el balón va al 12.
 *  - espalda:  hay una tripleta de señuelo y el 9 se la da al de atrás (el 10) para que juegue la línea.
 *  - zaguero:  el 15 aparece entre los dos centros.
 *
 * Cuándo se eligen:
 *  - Melé y touch propias: solo jugada de la línea (los delanteros están en la fase estática).
 *  - Primer ruck de cada posesión, después de ganarlo: dos jugadas encadenadas, tripleta y luego línea. Si solo se elige la de
 *    la tripleta, la de la línea es HEINEKEN. Con negro la línea arranca en cuanto el 10 recibe (la espalda,
 *    en el ruck siguiente); con rojo el delantero choca y la línea sale del ruck siguiente.
 */
export type PlayCall = 'rojo' | 'negro' | 'heineken' | 'cruz' | 'sombra' | 'espalda' | 'zaguero';

export const POD_PLAYS: PlayCall[] = ['rojo', 'negro'];
export const LINE_PLAYS: PlayCall[] = ['heineken', 'cruz', 'sombra', 'espalda', 'zaguero'];
/** Jugada de la línea de serie (si no se elige otra). */
export const DEFAULT_LINE: PlayCall = 'heineken';
export const isPodPlay = (c: PlayCall) => c === 'rojo' || c === 'negro';

const GQJ: Record<PlayCall, string> = { rojo: 'ROJO', negro: 'NEGRO', heineken: 'HEINEKEN', cruz: 'CRUZ', sombra: 'SOMBRA', espalda: 'ESPALDA', zaguero: 'ZAGUERO' };
const GENERIC: Record<PlayCall, string> = { rojo: 'TRIPLETA', negro: 'DETRÁS', heineken: 'A LA MANO', cruz: 'CRUCE', sombra: 'SEÑUELO', espalda: 'PANTALLA', zaguero: 'ENTRA EL 15' };

const HELP: Record<PlayCall, string> = {
  rojo: 'Tripleta de delanteros: los gordos cargan',
  negro: 'Tripleta: la punta la da por detrás al 10',
  heineken: 'A la mano: de mano en mano hasta el ala',
  cruz: 'Cruce 10-12 (en melé y touch, entre los centros)',
  sombra: 'El 13 se lanza por delante del 12 y la recibe el 12',
  espalda: 'Tripleta de señuelo y el 9 la da al de atrás (10)',
  zaguero: 'El zaguero aparece entre los dos centros',
};

export const playLabel = (c: PlayCall, gqj: boolean) => (gqj ? GQJ : GENERIC)[c];

/**
 * Jugadas del rival cuando ataca (fase a fase). Los equipos que no son los Quijotes usan nombres genéricos;
 * si el rival son los Gorilas, sus nombres de siempre.
 *  - carga:   un delantero coge el balón junto al ruck y choca (pocos metros, pocos errores).
 *  - mano:    a la mano: el balón va por la línea (10, 12, 13) hasta el ala (más hueco, más riesgo).
 *  - cruce:   el 10 se la da al centro que corta hacia dentro, contra la defensa que se abre.
 *  - zaguero: el 15 entra en la línea entre los centros.
 */
export type OppPlay = 'carga' | 'mano' | 'cruce' | 'zaguero';
const OPP_GENERIC: Record<OppPlay, string> = { carga: 'CARGA', mano: 'A LA MANO', cruce: 'CRUCE', zaguero: 'ENTRA EL 15' };
const OPP_GQJ: Record<OppPlay, string> = { carga: 'ROJO', mano: 'HEINEKEN', cruce: 'CRUZ', zaguero: 'ZAGUERO' };
export const oppPlayLabel = (p: OppPlay, gqj: boolean) => (gqj ? OPP_GQJ : OPP_GENERIC)[p];
export const playHelp = (c: PlayCall) => HELP[c];
/** Color del botón de cada jugada. */
export const playColor = (c: PlayCall) => (c === 'rojo' ? '#C62828' : c === 'negro' ? '#111111' : c === 'heineken' ? '#2E7D32' : c === 'espalda' ? '#1565C0' : '#FF4FA3');
