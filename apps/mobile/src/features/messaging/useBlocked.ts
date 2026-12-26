import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { safetyApi } from '@/api/safety';

/**
 * Si se tiene bloqueada a esa persona. Se mira cada vez que se vuelve a la pantalla, porque se
 * bloquea y se desbloquea desde otras; sin conexión se queda lo último que se supo.
 */
export function useBlocked(peerId: string) {
  const [blocked, setBlocked] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      safetyApi
        .blocked()
        .then((list) => current && setBlocked(list.some((p) => p.accountId === peerId)))
        .catch(() => undefined);
      return () => {
        current = false;
      };
    }, [peerId]),
  );
  return [blocked, setBlocked] as const;
}
