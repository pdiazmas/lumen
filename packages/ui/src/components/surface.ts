import { createContext, useContext } from 'react';
import { useTheme } from '../theme';

/** Dentro de una hoja: su fondo es el mismo gris con el que se rellenan los iconos fuera de ella. */
export const RaisedContext = createContext(false);

/** Relleno de los círculos de icono: siempre un paso por encima del fondo en el que están. */
export function useIconFill(): string {
  const { colors } = useTheme();
  return useContext(RaisedContext) ? colors.surface2 : colors.surface1;
}
