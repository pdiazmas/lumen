import { useEffect, useRef } from 'react';

/** Dice si la pantalla sigue abierta: salir a mitad de una subida es echarse atrás. */
export function useStillOpen() {
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  return open;
}
