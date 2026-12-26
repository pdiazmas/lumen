import { createContext, useContext } from 'react';
import { useTheme } from '../theme';

/** Dentro de una hoja o una tarjeta: su fondo es el mismo gris con el que se rellenan los controles fuera. */
export const RaisedContext = createContext(false);

/** Relleno de iconos, botones y campos: siempre un paso por encima del fondo en el que están. */
export function useControlFill(): string {
  const { colors } = useTheme();
  return useContext(RaisedContext) ? colors.surface2 : colors.surface1;
}
