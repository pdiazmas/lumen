import { useEffect, useState } from 'react';

const DELAY_MS = 300;

/** Lo escrito en un buscador, cuando se deja de teclear: una petición por palabra, no por letra. */
export function useDebounced(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
