import { useEffect, useState } from 'react';

/** Segundos que faltan. Vuelve a empezar con cada código pedido, aunque la espera sea la misma. */
export function useCountdown(seconds: number, challengeId: string | null) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [seconds, challengeId]);
  return left;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
