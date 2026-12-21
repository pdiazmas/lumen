import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { setCryptoBackend } from '@lumen/crypto';
import { nativeCryptoCore } from '../../modules/lumen-crypto';
import type { CallManager } from '@/calls/manager';
import { useSession } from '@/state/session';
import type { MessagingRuntime } from './runtime';

/**
 * unavailable: sin módulo nativo (navegador, Expo Go): no hay chat cifrado (D-29).
 * starting: abriendo la base de datos local y dando de alta el dispositivo.
 */
type Status = 'idle' | 'unavailable' | 'starting' | 'ready' | 'failed';

interface MessagingState {
  status: Status;
  runtime: MessagingRuntime | null;
  calls: CallManager | null;
}

export const useMessaging = create<MessagingState>(() => ({
  status: 'idle',
  runtime: null,
  calls: null,
}));

async function start(accountId: string): Promise<() => void> {
  const core = nativeCryptoCore();
  if (!core) {
    useMessaging.setState({ status: 'unavailable' });
    return () => undefined;
  }
  // Hermes no tiene WebAssembly: todo el cifrado del móvil va por el núcleo nativo.
  setCryptoBackend(core.backend);
  useMessaging.setState({ status: 'starting' });
  // Cifrado, base local y llamadas se cargan solo donde hay chat: en el navegador no se descargan.
  const { startEncryptedMessaging } = await import('./session');
  const { runtime, calls, stop } = await startEncryptedMessaging(accountId, core.engine);
  useMessaging.setState({ status: 'ready', runtime, calls });
  return stop;
}

/**
 * Arranca la mensajería al entrar y la para al salir. Al cerrar sesión el servidor borra el
 * dispositivo, así que se borra también todo lo guardado en el móvil.
 */
export function useMessagingLifecycle() {
  const accountId = useSession((s) => s.account?.id);
  const signedOut = useSession((s) => s.status === 'signedOut');

  useEffect(() => {
    if (!accountId || useMessaging.getState().runtime) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    start(accountId)
      .then((s) => (cancelled ? s() : (stop = s)))
      .catch((error: unknown) => {
        // Solo el tipo y el mensaje del error: nunca llevan contenido de chats ni claves.
        console.warn('No se ha podido arrancar la mensajería', String(error));
        useMessaging.setState({ status: 'failed' });
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [accountId]);

  useEffect(() => {
    if (!signedOut || useMessaging.getState().status === 'idle') return;
    useMessaging.setState({ status: 'idle', runtime: null, calls: null });
    void import('./sqliteStore').then(({ wipeMessagingStore }) => wipeMessagingStore());
  }, [signedOut]);
}

/** Datos de la mensajería que se vuelven a leer cada vez que llega o sale un mensaje. */
export function useMessagingData<T>(read: (runtime: MessagingRuntime) => Promise<T>) {
  const runtime = useMessaging((s) => s.runtime);
  const version = useSyncExternalStore(
    useCallback((onChange) => runtime?.subscribe(onChange) ?? (() => undefined), [runtime]),
    useCallback(() => runtime?.version ?? 0, [runtime]),
  );
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!runtime) return;
    let current = true;
    read(runtime)
      .then((value) => current && setData(value))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [runtime, read, version]);
  return data;
}
