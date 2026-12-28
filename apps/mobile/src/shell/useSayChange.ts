import { announce } from '@lumen/ui';
import { useEffect, useRef } from 'react';

/**
 * Dice en voz alta un dato de la pantalla cuando cambia sin que se haya movido el foco. Lo primero
 * que sale no se dice: ya se lee al entrar. `key` es qué cuenta como cambio, si no es el texto.
 */
export function useSayChange(text: string | null, key = text) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!text) return;
    if (last.current !== null && last.current !== key) announce(text);
    last.current = key;
  }, [text, key]);
}
