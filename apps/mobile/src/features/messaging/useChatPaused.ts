import type { ModeKey } from '@lumen/contracts';
import { useCallback, useEffect, useState } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

/** Cada cuánto se vuelve a mirar un chat en pausa, para poder escribir en cuanto se pueda. */
const RECHECK_MS = 30_000;

/** El chat se conserva pero su modo no deja escribir ni llamar ahora (un match que no está disponible). */
export function useChatPaused(peerId: string, mode: ModeKey): boolean {
  const [turn, setTurn] = useState(0);
  const read = useCallback(
    async (runtime: MessagingRuntime) => ({
      turn,
      paused:
        (await runtime
          .rules(mode)
          .paused?.(peerId)
          .catch(() => false)) ?? false,
    }),
    [peerId, mode, turn],
  );
  // Con el dato de antes mientras se vuelve a mirar: si no, la caja de escribir parpadea.
  const paused = useMessagingData(read, { keep: true })?.paused ?? false;
  useEffect(() => {
    if (!paused) return;
    const timer = setInterval(() => setTurn((n) => n + 1), RECHECK_MS);
    return () => clearInterval(timer);
  }, [paused]);
  return paused;
}
