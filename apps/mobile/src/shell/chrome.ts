import { Animated, Easing } from 'react-native';
import { usePreferences } from '@/state/preferences';

/**
 * Los menús de la app (pestañas y título arriba, barra de pilares abajo) se esconden al bajar por
 * una pantalla y vuelven al subir, para dejar todo el sitio al contenido. 1 = a la vista, 0 = escondidos.
 */
export const chromeShown = new Animated.Value(1);

let shown = true;

function move(to: boolean) {
  if (shown === to) return;
  shown = to;
  const { reduceMotion } = usePreferences.getState().accessibility;
  // Se anima el alto, que no puede ir por el hilo nativo.
  Animated.timing(chromeShown, {
    toValue: to ? 1 : 0,
    // Con «reducir movimiento» los menús aparecen y desaparecen sin deslizarse.
    duration: reduceMotion ? 0 : 180,
    easing: Easing.out(Easing.quad),
    useNativeDriver: false,
  }).start();
}

export const showChrome = () => move(true);

/** Paso mínimo de desplazamiento para contar como «bajar» o «subir» (evita temblores). */
const STEP = 6;
/** Arriba del todo los menús siempre están a la vista. */
const TOP_ZONE = 80;
/** Con poco que desplazar no merece la pena esconder nada. */
const MIN_EXTRA = 240;

/** Sigue el desplazamiento de una pantalla y esconde o enseña los menús según la dirección. */
export function chromeScrollTracker() {
  let last = 0;
  return (y: number, viewport: number, content: number) => {
    const delta = y - last;
    last = y;
    if (y <= 0 || delta < -STEP) move(true);
    else if (delta > STEP && y > TOP_ZONE && content - viewport > MIN_EXTRA) {
      // El rebote del final no cuenta como bajar.
      if (y + viewport < content) move(false);
    }
  };
}

/** Alto animado de un menú que se pliega: de su alto medido a cero, desvaneciéndose. */
export function collapsing(height: number) {
  return {
    height: chromeShown.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
    opacity: chromeShown,
    overflow: 'hidden' as const,
  };
}
