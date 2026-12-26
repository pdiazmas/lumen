import { AppState } from 'react-native';

/** Menos de esto fuera de la app (mirar un código, contestar una llamada) no recarga nada. */
export const AWAY_MS = 60_000;

/** Avisa al volver a la app, con los milisegundos que se ha estado fuera. Devuelve cómo dejarlo. */
export function onReturn(back: (away: number) => void) {
  let left: number | null = null;
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') {
      // iOS pasa por «inactive» y luego por «background»: cuenta desde el primero.
      left ??= Date.now();
      return;
    }
    const away = left === null ? 0 : Date.now() - left;
    left = null;
    back(away);
  });
  return () => sub.remove();
}
