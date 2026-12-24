import { Animated, Easing } from 'react-native';
import { usePreferences } from '@/state/preferences';

/**
 * Los menús de la app (pestañas y título arriba, barra de pilares abajo) se esconden al bajar por
 * una pantalla y vuelven al subir, para dejar todo el sitio al contenido. 1 = a la vista, 0 = escondidos.
 */
export const chromeShown = new Animated.Value(1);

let shown = true;
/** Hasta cuándo se ignora el desplazamiento: mientras los menús se mueven, la pantalla cambia de alto. */
let settledAt = 0;

const DURATION_MS = 180;
/** Margen tras la animación para que la lista termine de recolocarse. */
const SETTLE_MS = DURATION_MS + 170;

function move(to: boolean) {
  if (shown === to) return;
  shown = to;
  settledAt = Date.now() + SETTLE_MS;
  const { reduceMotion } = usePreferences.getState().accessibility;
  // Se anima el alto, que no puede ir por el hilo nativo.
  Animated.timing(chromeShown, {
    toValue: to ? 1 : 0,
    // Con «reducir movimiento» los menús aparecen y desaparecen sin deslizarse.
    duration: reduceMotion ? 0 : DURATION_MS,
    easing: Easing.out(Easing.quad),
    useNativeDriver: false,
  }).start();
}

export const showChrome = () => move(true);

/** Recorrido seguido hacia abajo para esconder los menús, y hacia arriba para enseñarlos. */
const HIDE_AFTER = 40;
const SHOW_AFTER = 28;
/** Arriba del todo los menús siempre están a la vista. */
const TOP_ZONE = 80;
/**
 * Con poco que desplazar no merece la pena esconder nada: al esconderse los menús la pantalla
 * crece, y si el contenido dejara de caber la lista saltaría y los volvería a enseñar.
 */
const MIN_EXTRA = 360;

/**
 * Sigue el desplazamiento de una pantalla y esconde o enseña los menús según la dirección. Cuenta
 * el recorrido seguido en un sentido, no cada paso, y no escucha mientras los menús se mueven:
 * así un temblor del dedo o el propio cambio de alto no los hace rebotar.
 */
export function chromeScrollTracker() {
  /** Desde dónde se mide el recorrido: el último punto en que cambió el sentido. */
  let anchor = 0;
  let last = 0;
  let down = true;
  let settling = false;
  let beyond = false;
  return (y: number, viewport: number, content: number) => {
    if (Date.now() < settledAt) {
      settling = true;
      return;
    }
    // Lo que se movió mientras los menús se plegaban no cuenta como recorrido.
    if (settling) {
      settling = false;
      anchor = last = y;
    }
    const goingDown = y > last;
    if (y !== last && goingDown !== down) {
      down = goingDown;
      anchor = last;
    }
    last = y;
    if (y <= 0) return move(true);
    // Pasado el final manda el rebote elástico de la lista, no el dedo: lo que recorra al volver
    // a su sitio no cuenta, y el recorrido se mide desde donde termina.
    if (y + viewport > content) {
      beyond = true;
      return;
    }
    if (beyond) {
      beyond = false;
      anchor = y;
    }
    const travelled = y - anchor;
    if (travelled <= -SHOW_AFTER) move(true);
    else if (travelled >= HIDE_AFTER && y > TOP_ZONE && content - viewport > MIN_EXTRA) move(false);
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
