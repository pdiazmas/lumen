import { useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const startOf = (d: Date, days = 0) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
const startOfToday = () => startOf(new Date());

const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

/** Un solo reloj para todas las filas: avisa a medianoche y al volver a la app. */
function watch(): () => void {
  const tell = () => listeners.forEach((l) => l());
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    timer = setTimeout(
      () => {
        tell();
        wait();
      },
      startOf(new Date(), 1) - Date.now() + 1000,
    );
  };
  wait();
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') tell();
  });
  return () => {
    clearTimeout(timer);
    app.remove();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  stop ??= watch();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    stop?.();
    stop = null;
  };
}

/** El día de hoy. Repinta al cambiar: sin él, lo de ayer seguía saliendo como de hoy. */
export function useToday(): Date {
  const start = useSyncExternalStore(subscribe, startOfToday, startOfToday);
  return useMemo(() => new Date(start), [start]);
}
