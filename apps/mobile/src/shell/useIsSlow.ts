import { useEffect, useState } from 'react';

/** A partir de aquí, una rueda sin explicación parece una app colgada. */
const SLOW_AFTER_MS = 5_000;

/** Si lo que está en marcha tarda más de lo normal, para decir por qué. */
export function useIsSlow(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);
  return busy && slow;
}
