import { useEffect, useRef } from 'react';

const FIRST_MS = 4_000;
const MAX_MS = 30_000;

/**
 * Mientras una carga sigue fallando por falta de conexión, la repite sola con esperas crecientes:
 * al volver la red la pantalla se recupera sin tocar «Reintentar».
 */
export function useRetryWhile(failing: boolean, retry: () => unknown) {
  const attempt = useRef(0);
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (!failing) {
      attempt.current = 0;
      return;
    }
    const wait = Math.min(FIRST_MS * 2 ** attempt.current, MAX_MS);
    const timer = setTimeout(() => {
      attempt.current += 1;
      void latest.current();
    }, wait);
    return () => clearTimeout(timer);
  });
}
