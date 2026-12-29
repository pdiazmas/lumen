import type { OpenOptions } from './store';

/** Lo que se espera a que la otra pestaña suelte los chats antes de quitárselos (puede estar dormida). */
const YIELD_MS = 3_000;
/** Al recargar, la página anterior tarda un momento en soltarlos: no es otra pestaña. */
const RELOAD_GRACE_MS = 500;

/**
 * Los chats solo pueden estar abiertos en una pestaña: dos con las mismas claves de cifrado se las
 * estropearían (D-288). Espera el turno y devuelve cómo soltarlo.
 */
export async function takeTurn(
  name: string,
  { onWaiting, onLost, signal }: Pick<OpenOptions, 'onWaiting' | 'onLost' | 'signal'>,
): Promise<() => void> {
  // Navegador antiguo o página sin HTTPS: no hay turnos entre pestañas.
  if (!navigator.locks) return () => undefined;
  const channel = new BroadcastChannel(name);
  /** Se resuelve al conseguirlo. Si después lo roba otra pestaña, avisa con `onLost`. */
  const hold = (options: LockOptions) =>
    new Promise<() => void>((resolve, reject) => {
      let held = false;
      navigator.locks
        .request(name, options, () => {
          held = true;
          return new Promise<void>(resolve);
        })
        .catch((error: unknown) => (held ? onLost?.() : reject(error as Error)));
    });

  const queued = new AbortController();
  const steal = () => {
    channel.postMessage('ceder');
    setTimeout(() => queued.abort(), YIELD_MS);
  };
  const waiting = setTimeout(() => onWaiting?.(steal), RELOAD_GRACE_MS);
  const giveUp = () => queued.abort();
  signal?.addEventListener('abort', giveUp);
  try {
    const release = await hold({ signal: queued.signal }).catch((error: unknown) => {
      if (signal?.aborted) throw error;
      return hold({ steal: true });
    });
    channel.onmessage = () => onLost?.();
    onWaiting?.(null);
    return () => {
      channel.close();
      release();
    };
  } catch (error) {
    channel.close();
    throw error;
  } finally {
    clearTimeout(waiting);
    signal?.removeEventListener('abort', giveUp);
  }
}
