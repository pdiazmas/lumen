import { useEffect, useState } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';

/** Nombre visible de un contacto: nombre o, si no tiene, @usuario. */
export function usePeerName(runtime: MessagingRuntime, peerId: string): string {
  const [name, setName] = useState('');
  useEffect(() => {
    let current = true;
    runtime
      .profile(peerId)
      .then((p) => current && setName(p.displayName ?? `@${p.username}`))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [runtime, peerId]);
  return name;
}
