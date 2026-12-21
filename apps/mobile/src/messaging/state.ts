import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { nativeSignalEngine } from '../../modules/lumen-signal';
import { callsApi } from '@/calls/api';
import { liveKitEngine } from '@/calls/livekit';
import { CallManager } from '@/calls/manager';
import { pillarModePolicies } from '@/pillars/policies';
import { useSession } from '@/state/session';
import { directoryApi, messagingApi } from './api';
import { nativeAttachmentFiles } from './attachments';
import { backupIfDue } from './backup';
import { MessagingRuntime } from './runtime';
import { openMessagingStore, wipeMessagingStore } from './sqliteStore';
import { connectStream } from './stream';

/** Cada cuánto se borran los mensajes temporales caducados (MSG-06). */
const PURGE_MS = 60_000;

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
  const engine = nativeSignalEngine();
  if (!engine) {
    useMessaging.setState({ status: 'unavailable' });
    return () => undefined;
  }
  useMessaging.setState({ status: 'starting' });
  const runtime = new MessagingRuntime({
    accountId,
    engine,
    api: messagingApi,
    store: await openMessagingStore(),
    files: nativeAttachmentFiles,
    profiles: directoryApi.profile,
    policies: pillarModePolicies(),
  });
  await runtime.start();
  const calls = new CallManager({ runtime, api: callsApi, engine: liveKitEngine });
  useMessaging.setState({ status: 'ready', runtime, calls });
  void backupIfDue(runtime).catch(() => undefined);
  const purge = setInterval(() => void runtime.purgeExpired().catch(() => undefined), PURGE_MS);
  const disconnect = connectStream(
    () => useSession.getState().tokens?.accessToken ?? null,
    () => void runtime.sync().catch(() => undefined),
  );
  return () => {
    clearInterval(purge);
    disconnect();
  };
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
      .catch(() => useMessaging.setState({ status: 'failed' }));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [accountId]);

  useEffect(() => {
    if (!signedOut || useMessaging.getState().status === 'idle') return;
    useMessaging.setState({ status: 'idle', runtime: null, calls: null });
    void wipeMessagingStore();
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
