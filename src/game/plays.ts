/**
 * Jugadas del ataque. Los Gorilas Quijotes usan sus nombres de siempre; el resto de equipos, unos genéricos parecidos.
 *
 * Tripleta (delanteros). En rojo y negro el delantero de fuera, que está algo más abierto, se lanza un poco hacia dentro:
 *  - rojo:     la punta se la da a él, que entra lanzado (genérico: TRIPLETA).
 *  - negro:    él hace de señuelo: la punta la suelta por detrás al 10 y el balón sale jugado por la línea.
 *  - fuenlabrada: el 10 se pone para recibir del 9 y la tripleta espera por fuera de él: del 9 al 10 y del 10 a la punta, que carga.
 * Línea (tres cuartos):
 *  - heineken: jugar a la mano: el balón va de mano en mano por la línea (10, 12, 13 y ala). Es la de serie.
 *  - cruz:     REDOBLE (antes CRUZ; el nombre interno sigue siendo cruz): el 10 se la da al 12, que se lanza hacia dentro, hacia el 10; el 10 se redobla por su espalda y el 12
 *              se la devuelve (con el pase a cualquier lado). La línea espera para el pase que sale del redoble, al 13.
 *  - sombra:   el 13 sale por fuera del 12, corre recto un poco y luego se lanza en curva hasta las manos del 10, como si
 *              fuera a quitarle el balón (señuelo), y el 10 se la da al 12, que viene detrás, hondo, por la espalda del 13.
 *  - zaguero:  como heineken, pero cuando le llega al 12 se lanza el 15 entre los dos centros y la recibe él.
 *
 * Cuándo se eligen:
 *  - Melé y touch propias: solo jugada de la línea (los delanteros están en la fase estática).
 *  - Touch propia REDUCIDA: con los delanteros que sobran se monta una tripleta, así que también se elige rojo o negro.
 *  - Primer ruck de cada posesión, después de ganarlo: dos jugadas encadenadas, tripleta y luego línea. Si solo se elige la de
 *    la tripleta, la de la línea es HEINEKEN. Con negro la línea arranca en cuanto el 10 recibe; con rojo y
 *    fuenlabrada el delantero choca y la línea sale del ruck siguiente.
 */
export type PlayCall = 'rojo' | 'negro' | 'fuenlabrada' | 'heineken' | 'cruz' | 'sombra' | 'zaguero';

export const POD_PLAYS: PlayCall[] = ['rojo', 'negro', 'fuenlabrada'];
/** Las de la tripleta que se monta con los que sobran en la touch reducida (el 10, detrás de ella). */
export const LINEOUT_POD_PLAYS: PlayCall[] = ['rojo', 'negro'];
/** Orden en los paneles: HEINEKEN, SOMBRA, REDOBLE y ZAGUERO. */
export const LINE_PLAYS: PlayCall[] = ['heineken', 'sombra', 'cruz', 'zaguero'];
/** Jugada de la línea de serie (si no se elige otra). */
export const DEFAULT_LINE: PlayCall = 'heineken';
export const isPodPlay = (c: PlayCall) => POD_PLAYS.includes(c);

const GQJ: Record<PlayCall, string> = { rojo: 'ROJO', negro: 'NEGRO', fuenlabrada: 'FUENLABRADA', heineken: 'HEINEKEN', cruz: 'REDOBLE', sombra: 'SOMBRA', zaguero: 'ZAGUERO' };
const GENERIC: Record<PlayCall, string> = { rojo: 'TRIPLETA', negro: 'DETRÁS', fuenlabrada: '10 Y TRIPLETA', heineken: 'A LA MANO', cruz: 'REDOBLE', sombra: 'SEÑUELO', zaguero: 'ENTRA EL 15' };

/**
 * Qué hace cada jugada y, en las de la línea, lo que se arriesga: HEINEKEN es con diferencia la que más ensayos da; ZAGUERO
 * mete un hombre más; REDOBLE y SOMBRA salen menos veces (el 10 y el 12 reciben con la defensa encima). Cabe en el panel
 * del primer ruck (340 px).
 */
const HELP: Record<PlayCall, string> = {
  rojo: 'La punta se la da al gordo de fuera, que entra a chocar',
  negro: 'La punta la suelta por detrás al 10 y juega la línea',
  fuenlabrada: 'Del 9 al 10 y del 10 a la tripleta, que carga por fuera',
  heineken: 'A la mano: de mano en mano hasta el ala · la más segura',
  cruz: 'Al 12, que va hacia dentro, y vuelta al 10 · arriesgada',
  sombra: 'El 13 recto y en curva al 10; el 12 por detrás · arriesgada',
  zaguero: 'A la mano hasta el 12 y entra el zaguero · un hombre más',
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
const OPP_GQJ: Record<OppPlay, string> = { carga: 'ROJO', mano: 'HEINEKEN', cruce: 'REDOBLE', zaguero: 'ZAGUERO' };
export const oppPlayLabel = (p: OppPlay, gqj: boolean) => (gqj ? OPP_GQJ : OPP_GENERIC)[p];
export const playHelp = (c: PlayCall) => HELP[c];
/** Color del botón elegido: rosa la de la tripleta, verde la de la línea. */
export const playColor = (c: PlayCall) => (isPodPlay(c) ? '#FF4FA3' : '#2E7D32');
