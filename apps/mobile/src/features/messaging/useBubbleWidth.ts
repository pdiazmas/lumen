import { space } from '@lumen/ui';
import { useWindowDimensions } from 'react-native';

/** Ancho máximo de una burbuja, menos los márgenes de la pantalla y los suyos (ver `ChatBubble`). */
const BUBBLE_SHARE = 0.78;

/** Ancho para lo que va dentro de una burbuja: el deseado o, en un móvil estrecho, lo que quepa. */
export function useBubbleWidth(wanted: number): number {
  const { width } = useWindowDimensions();
  return Math.floor(Math.min(wanted, (width - 2 * space[5]) * BUBBLE_SHARE - 2 * space[3]));
}
