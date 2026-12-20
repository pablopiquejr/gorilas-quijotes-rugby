/**
 * Jugadas del ataque. Los Gorilas Quijotes usan sus nombres de siempre; el resto de equipos, unos genéricos parecidos.
 *
 * Tripleta (delanteros):
 *  - rojo:    la punta de la tripleta se la da al delantero de fuera.
 *  - negro:   la punta de la tripleta se la da por detrás al 3/4 que tiene en la sombra (el 10).
 * Línea (tres cuartos):
 *  - cruz:    el 12 cruza por dentro del 10.
 *  - sombra:  el 12 corre plano de pantalla y el 13 recibe por detrás de él.
 *  - zaguero: el 15 entra en la línea entre los dos centros.
 *
 * Cuándo se eligen:
 *  - Melé y touch propias: solo jugada de la línea (los delanteros están en la fase estática).
 *  - Primer ruck de cada posesión: dos jugadas encadenadas, tripleta y luego línea. Con negro la línea
 *    arranca en cuanto el 10 recibe; con rojo el delantero choca y la línea sale del ruck siguiente.
 */
export type PlayCall = 'rojo' | 'negro' | 'cruz' | 'sombra' | 'zaguero';

export const POD_PLAYS: PlayCall[] = ['rojo', 'negro'];
export const LINE_PLAYS: PlayCall[] = ['cruz', 'sombra', 'zaguero'];
export const isPodPlay = (c: PlayCall) => c === 'rojo' || c === 'negro';

const GQJ: Record<PlayCall, string> = { rojo: 'ROJO', negro: 'NEGRO', cruz: 'CRUZ', sombra: 'SOMBRA', zaguero: 'ZAGUERO' };
const GENERIC: Record<PlayCall, string> = { rojo: 'FUERA', negro: 'DETRÁS', cruz: 'CRUCE', sombra: 'PANTALLA', zaguero: 'ENTRA EL 15' };

const HELP: Record<PlayCall, string> = {
  rojo: 'Tripleta: la punta la da al delantero de fuera',
  negro: 'Tripleta: la punta la da por detrás al 10',
  cruz: 'El 12 cruza por dentro del 10',
  sombra: 'El 12 corre de pantalla y el 13 recibe por detrás',
  zaguero: 'El zaguero entra entre los centros',
};

export const playLabel = (c: PlayCall, gqj: boolean) => (gqj ? GQJ : GENERIC)[c];
export const playHelp = (c: PlayCall) => HELP[c];
/** Color del botón de cada jugada. */
export const playColor = (c: PlayCall) => (c === 'rojo' ? '#C62828' : c === 'negro' ? '#111111' : '#FF4FA3');
