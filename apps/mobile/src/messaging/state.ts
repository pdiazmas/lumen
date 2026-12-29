import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { MODES, type ModeKey } from '@lumen/contracts';
import type { CallManager } from '@/calls/manager';
import { retryWait } from '@/api/useRetryWhile';
import { useSession } from '@/state/session';
import { cryptoEngine } from './engine';
import type { MessagingRuntime, PeerNotice } from './runtime';
import { NewerSchemaError } from './schemaVersion';

/**
 * unavailable: sin núcleo de cifrado (Expo Go, un navegador muy antiguo): no hay chat (D-288).
 * outdated: los chats los guardó una versión posterior de la app; esta no los puede abrir.
 * elsewhere: en el navegador, los chats están abiertos en otra pestaña (D-288).
 * starting: abriendo la base de datos local y dando de alta el dispositivo.
 */
type Status = 'idle' | 'unavailable' | 'outdated' | 'elsewhere' | 'starting' | 'ready' | 'failed';

interface MessagingState {
  status: Status;
  runtime: MessagingRuntime | null;
  /** Null también donde no hay llamadas: el navegador. */
  calls: CallManager | null;
  /** Trae aquí los chats abiertos en otra pestaña. */
  takeOver: (() => void) | null;
}

const CLOSED = { runtime: null, calls: null, takeOver: null };

export const useMessaging = create<MessagingState>(() => ({
  status: 'idle',
  ...CLOSED,
}));

type Stop = () => Promise<void>;

/** `signal`: ya no hace falta. `onLost`: otra pestaña del navegador se ha llevado los chats. */
async function start(accountId: string, signal: AbortSignal, onLost: () => void): Promise<Stop> {
  const engine = await cryptoEngine();
  if (signal.aborted) return async () => undefined;
  if (!engine) {
    useMessaging.setState({ status: 'unavailable' });
    return async () => undefined;
  }
  useMessaging.setState({ status: 'starting', ...CLOSED });
  // La base local y las llamadas se cargan solo donde hay chat.
  const { startEncryptedMessaging } = await import('./session');
  const { runtime, calls, stop } = await startEncryptedMessaging(accountId, engine, {
    signal,
    onLost,
    onWaiting: (takeOver) =>
      useMessaging.setState({ status: takeOver ? 'elsewhere' : 'starting', takeOver }),
  });
  // Se ha cerrado la sesión mientras arrancaba: no se deja puesta para quien entre después (EST2-08).
  if (signal.aborted) {
    await stop();
    return async () => undefined;
  }
  useMessaging.setState({ status: 'ready', runtime, calls });
  return stop;
}

/**
 * Arranca y, si falla (app abierta sin conexión), lo vuelve a intentar con esperas crecientes
 * mientras alguien lo necesite: los chats llegan solos cuando vuelve la red.
 */
async function startUntilReady(
  accountId: string,
  signal: AbortSignal,
  onLost: () => void,
): Promise<Stop | null> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await start(accountId, signal, onLost);
    } catch (error: unknown) {
      if (signal.aborted) return null;
      // Solo el tipo y el mensaje del error: nunca llevan contenido de chats ni claves.
      console.warn('No se ha podido arrancar la mensajería', String(error));
      if (error instanceof NewerSchemaError) {
        useMessaging.setState({ status: 'outdated' });
        return null;
      }
      useMessaging.setState({ status: 'failed' });
      await new Promise((resolve) => setTimeout(resolve, retryWait(attempt)));
      if (signal.aborted) return null;
    }
  }
}

interface Boot {
  accountId: string;
  users: number;
  end: AbortController;
  stop: Promise<Stop | null>;
}
let boot: Boot | null = null;

/** Arranca y, cada vez que otra pestaña se lleva los chats, los suelta y vuelve a esperar turno. */
function launch(accountId: string): Boot {
  const end = new AbortController();
  const run = (): Promise<Stop | null> => {
    let lost = false;
    const mine = startUntilReady(accountId, end.signal, () => {
      if (lost || end.signal.aborted) return;
      lost = true;
      useMessaging.setState({ status: 'starting', ...CLOSED });
      fresh.stop = mine.then(async (stop) => {
        await stop?.();
        return end.signal.aborted ? null : run();
      });
    });
    return mine;
  };
  const fresh: Boot = { accountId, users: 0, end, stop: Promise.resolve(null) };
  fresh.stop = run();
  return fresh;
}

/**
 * Un solo arranque por cuenta aunque el efecto se monte dos veces seguidas: el segundo se suma al
 * primero en vez de dar de alta el dispositivo y descargar otra vez. Se para cuando nadie lo usa.
 */
function acquire(accountId: string): () => void {
  if (boot?.accountId !== accountId) boot = launch(accountId);
  const mine = boot;
  mine.users += 1;
  return () => {
    mine.users -= 1;
    if (mine.users > 0) return;
    if (boot === mine) boot = null;
    mine.end.abort();
    void mine.stop.then((stop) => stop?.());
  };
}

/**
 * Arranca la mensajería al entrar y la para al salir. Quien cierra la sesión borra también los chats
 * de este dispositivo. Si la cierra el servidor (ha caducado, la han cerrado desde otro sitio) se quedan,
 * cifrados: al volver a entrar siguen ahí, y otra cuenta los borra al abrir la suya (OFF2-01).
 */
export function useMessagingLifecycle() {
  const accountId = useSession((s) => s.account?.id);
  const signedOut = useSession((s) => s.status === 'signedOut');
  const expelled = useSession((s) => s.expelled);
  /** Se han dejado los chats de una sesión que cerró el servidor. */
  const kept = useRef(false);
  const last = useRef<string>(undefined);

  useEffect(() => {
    if (!accountId) return;
    last.current = accountId;
    return acquire(accountId);
  }, [accountId]);

  useEffect(() => {
    // Sin núcleo de cifrado no ha llegado a haber nada que borrar.
    const { status } = useMessaging.getState();
    const running = status !== 'idle' && status !== 'unavailable';
    if (!signedOut || !(running || kept.current)) return void (kept.current = false);
    useMessaging.setState({ status: 'idle', ...CLOSED });
    // Si después de cerrarla el servidor la persona sale a propósito, se borran igual (R3A-12).
    kept.current = expelled;
    if (expelled) return;
    void import('./localStore').then(({ wipeMessagingStore }) => wipeMessagingStore());
    void import('./attachments').then(({ wipeAttachmentFiles }) => wipeAttachmentFiles());
    const mine = last.current;
    if (mine) void import('./backup').then(({ forgetBackupKey }) => forgetBackupKey(mine));
  }, [signedOut, expelled]);
}

/**
 * Datos de la mensajería que se vuelven a leer cada vez que llega o sale un mensaje. Si cambia lo que
 * se pide, lo anterior no vale mientras llega lo nuevo: los nombres de unos salían en los mensajes de
 * otros (EST2-07). `keep` lo conserva, para ampliar una lista sin que parpadee. `paused`: tapada por otra
 * pantalla, no se relee hasta que vuelve a verse (R5A-03).
 */
export function useMessagingData<T>(
  read: (runtime: MessagingRuntime) => Promise<T>,
  { keep = false, paused = false }: { keep?: boolean; paused?: boolean } = {},
) {
  const runtime = useMessaging((s) => s.runtime);
  const seen = useRef(0);
  const version = useSyncExternalStore(
    useCallback((onChange) => runtime?.subscribe(onChange) ?? (() => undefined), [runtime]),
    useCallback(() => {
      if (!paused) seen.current = runtime?.version ?? 0;
      return seen.current;
    }, [runtime, paused]),
  );
  const [data, setData] = useState<{ read: unknown; value: T } | null>(null);
  useEffect(() => {
    if (!runtime) return;
    let current = true;
    read(runtime)
      .then((value) => current && setData({ read, value }))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [runtime, read, version]);
  return data && (keep || data.read === read) ? data.value : null;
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
 * (`unreadableFrom`), un dispositivo nuevo (`newDeviceOf`) o una edición deshecha (`editUndoneIn`).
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

const unreadIn = (modes: ModeKey[]) => async (runtime: MessagingRuntime) => {
  const lists = await Promise.all(modes.map((mode) => runtime.conversations(mode)));
  return lists.flat().filter((chat) => chat.unread > 0).length;
};
const readUnread = unreadIn(COUNTED_MODES);
const readDating = unreadIn(['dating']);

/** Cuántas conversaciones tienen algo sin leer, para el punto del acceso a Mensajes. */
export function useUnreadChats(): number {
  return useMessagingData(readUnread) ?? 0;
}

/** Las de Citas, que solo se señalan dentro de Citas. */
export function useUnreadDating(): number {
  return useMessagingData(readDating) ?? 0;
}
