import { useEffect, useState } from 'react';

const PAUSE_MS = 300;

/** Un valor que espera a que se deje de escribir, para no pedir una búsqueda por letra. */
export function useDebounced<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
