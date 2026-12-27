import { usePreventRemove } from 'expo-router';

/** Volver con el botón de Android, el gesto de iPhone o la flecha. El del navegador no se frena. */
const BACK = ['GO_BACK', 'POP'];

/**
 * Una pantalla con pasos dentro: mientras `active`, volver retrocede un paso en vez de cerrarla y
 * perder lo que se había puesto. Cambiar de sección o seguir adelante sí la cierra. Devuelve cómo
 * dejar de frenarla, para salir al terminar.
 */
export const useStepBack = (active: boolean, back: () => void) =>
  usePreventRemove(active, ({ data, repeat }) =>
    BACK.includes(data.action.type) ? back() : repeat(),
  );
