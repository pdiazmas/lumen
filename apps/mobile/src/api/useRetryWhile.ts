import { useEffect, useRef } from 'react';

const FIRST_MS = 4_000;
const MAX_MS = 30_000;

/** Espera antes del intento n (0, 1, 2…): crece al doble hasta medio minuto. */
export const retryWait = (attempt: number) => Math.min(FIRST_MS * 2 ** attempt, MAX_MS);

/**
 * Mientras una carga sigue fallando por algo pasajero (sin red, el servidor reiniciándose), la repite sola con esperas crecientes:
 * al volver la red la pantalla se recupera sin tocar «Reintentar». El ciclo no depende de que la
 * pantalla se vuelva a pintar: un intento que falla igual no cambia nada en ella.
 */
export function useRetryWhile(failing: boolean, retry: () => unknown) {
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (!failing) return;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        attempt += 1;
        void latest.current();
        schedule();
      }, retryWait(attempt));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [failing]);
}
