import { useEffect } from 'react';
import { AppState } from 'react-native';
import { refreshVisible } from '@/api/visible';

/** Menos de esto fuera de la app (mirar un código, contestar una llamada) no recarga nada. */
const AWAY_MS = 60_000;

/** Al volver a la app después de un rato, lo que hay a la vista se pone al día: el foco no cambia. */
export function useRefreshOnReturn() {
  useEffect(() => {
    let left: number | null = null;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        left ??= Date.now();
        return;
      }
      const away = left === null ? 0 : Date.now() - left;
      left = null;
      if (away >= AWAY_MS) void refreshVisible();
    });
    return () => sub.remove();
  }, []);
}
