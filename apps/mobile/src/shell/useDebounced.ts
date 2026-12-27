import { useEffect, useState } from 'react';

/** Pausa entre teclas antes de buscar, para no lanzar una petición por letra ni a quien teclea despacio. */
export const DEBOUNCE_MS = 450;

/** El último valor que lleva quieto lo que dura la pausa. */
export function useDebounced<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return undefined;
    const timer = setTimeout(() => setSettled(value), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, settled]);
  return settled;
}
