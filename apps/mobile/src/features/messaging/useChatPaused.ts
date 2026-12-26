import type { ModeKey } from '@lumen/contracts';
import { useCallback } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

/** El chat se conserva pero su modo no deja escribir ni llamar ahora (un match que no está disponible). */
export function useChatPaused(peerId: string, mode: ModeKey): boolean {
  const read = useCallback(
    async (runtime: MessagingRuntime) =>
      (await runtime
        .rules(mode)
        .paused?.(peerId)
        .catch(() => false)) ?? false,
    [peerId, mode],
  );
  return useMessagingData(read) ?? false;
}
