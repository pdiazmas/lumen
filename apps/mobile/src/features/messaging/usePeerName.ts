import { useCallback } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

/** Nombre visible de una conversación: el del grupo o el del contacto (nombre o @usuario). */
export function usePeerName(peerId: string): string {
  const read = useCallback((r: MessagingRuntime) => r.displayName(peerId), [peerId]);
  return useMessagingData(read) ?? '';
}
