import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { MODES } from '@lumen/contracts';
import { setCryptoBackend } from '@lumen/crypto';
import { nativeCryptoCore } from '../../modules/lumen-crypto';
import type { CallManager } from '@/calls/manager';
import { retryWait } from '@/api/useRetryWhile';
import { useSession } from '@/state/session';
import type { MessagingRuntime, PeerNotice } from './runtime';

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
 * Arranca y, si falla (app abierta sin conexión), lo vuelve a intentar con esperas crecientes
 * mientras alguien lo necesite: los chats llegan solos cuando vuelve la red.
 */
async function startUntilReady(
  accountId: string,
  wanted: () => boolean,
): Promise<(() => void) | null> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await start(accountId);
    } catch (error: unknown) {
      // Solo el tipo y el mensaje del error: nunca llevan contenido de chats ni claves.
      console.warn('No se ha podido arrancar la mensajería', String(error));
      useMessaging.setState({ status: 'failed' });
      await new Promise((resolve) => setTimeout(resolve, retryWait(attempt)));
      if (!wanted()) return null;
    }
  }
}

interface Boot {
  accountId: string;
  users: number;
  stop: Promise<(() => void) | null>;
}
let boot: Boot | null = null;

/**
 * Un solo arranque por cuenta aunque el efecto se monte dos veces seguidas: el segundo se suma al
 * primero en vez de dar de alta el dispositivo y descargar otra vez. Se para cuando nadie lo usa.
 */
function acquire(accountId: string): () => void {
  if (boot?.accountId !== accountId) {
    const fresh: Boot = { accountId, users: 0, stop: Promise.resolve(null) };
    fresh.stop = startUntilReady(accountId, () => fresh.users > 0);
    boot = fresh;
  }
  const mine = boot;
  mine.users += 1;
  return () => {
    mine.users -= 1;
    if (mine.users === 0 && boot === mine) boot = null;
    void mine.stop.then((stop) => {
      if (mine.users === 0) stop?.();
    });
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
    if (!accountId) return;
    return acquire(accountId);
  }, [accountId]);

  useEffect(() => {
    if (!signedOut || useMessaging.getState().status === 'idle') return;
    useMessaging.setState({ status: 'idle', runtime: null, calls: null });
    void import('./sqliteStore').then(({ wipeMessagingStore }) => wipeMessagingStore());
    void import('./attachments').then(({ wipeAttachmentFiles }) => wipeAttachmentFiles());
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

/**
 * El primero de estos contactos cuya identidad ha cambiado y falta aceptar, o null. Es un dato leído con cada cambio de
 * la mensajería, no una consulta directa al runtime: así la pantalla se entera con el chat abierto.
 */
export function useChangedIdentity(accountIds: string[]): string | null {
  const key = accountIds.join(',');
  const read = useCallback(
    async (runtime: MessagingRuntime) =>
      key.split(',').find((id) => runtime.identityChanges.has(id)) ?? null,
    [key],
  );
  return useMessagingData(read);
}

/**
 * Si hay un aviso pendiente sobre ese contacto: un mensaje suyo que no se pudo descifrar
 * (`unreadableFrom`) o un dispositivo nuevo (`newDeviceOf`).
 */
export function usePeerNotice(kind: PeerNotice, peerId: string): boolean {
  const read = useCallback(
    async (runtime: MessagingRuntime) => runtime[kind].has(peerId),
    [kind, peerId],
  );
  return useMessagingData(read) ?? false;
}

/** Los modos cuyos chats cuentan fuera de Mensajes: los de Citas no se asoman a otras pantallas. */
const COUNTED_MODES = MODES.filter((mode) => mode !== 'dating');

const readUnread = async (runtime: MessagingRuntime) => {
  const lists = await Promise.all(COUNTED_MODES.map((mode) => runtime.conversations(mode)));
  return lists.flat().filter((chat) => chat.unread > 0).length;
};

/** Cuántas conversaciones tienen algo sin leer, para el punto del acceso a Mensajes. */
export function useUnreadChats(): number {
  return useMessagingData(readUnread) ?? 0;
}
