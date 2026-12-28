import { randomUUID } from 'expo-crypto';
import { useCallback, useRef } from 'react';

/**
 * Manda algo con el mismo id mientras se reintenta sin cambiarlo: si se guardó y lo que se perdió
 * fue la respuesta, el servidor lo reconoce y no queda dos veces.
 */
export function useSendOnce<B extends object, R>(send: (body: B & { id: string }) => Promise<R>) {
  const attempt = useRef<{ content: string; id: string } | null>(null);
  return useCallback(
    async (body: B): Promise<R> => {
      const content = JSON.stringify(body);
      if (attempt.current?.content !== content) attempt.current = { content, id: randomUUID() };
      const sent = await send({ ...body, id: attempt.current.id });
      attempt.current = null;
      return sent;
    },
    [send],
  );
}
