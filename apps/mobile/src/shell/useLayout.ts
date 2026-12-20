import { useWindowDimensions } from 'react-native';

/** Ordenador a partir de 1024 px de ancho (diseños d-*, barra lateral); por debajo, móvil (m-*). */
export const DESKTOP_MIN_WIDTH = 1024;

export function useIsDesktop(): boolean {
  return useWindowDimensions().width >= DESKTOP_MIN_WIDTH;
}
