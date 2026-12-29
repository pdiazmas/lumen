import { parseResponse, StreamServerMessageSchema } from '@lumen/contracts';
import { API_URL } from '@/api/client';

const STREAM_PATH = '/v1/messaging/stream';
/** En la web la API está en el mismo sitio que la página, y no todos los navegadores admiten rutas sueltas. */
const streamUrl = () => (API_URL || window.location.origin).replace(/^http/, 'ws') + STREAM_PATH;
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];
/** Lo que se espera el saludo del servidor antes de dar la conexión por colgada. */
const READY_WAIT_MS = 5_000;

function isServerMessage(data: unknown): boolean {
  try {
    parseResponse(StreamServerMessageSchema, JSON.parse(String(data)));
    return true;
  } catch {
    return false;
  }
}

/**
 * Aviso en tiempo real de que hay sobres nuevos. No transporta mensajes: solo despierta a la app
 * para que los descargue. El token va en el primer mensaje, nunca en la URL (regla de código 9).
 * Si se corta, vuelve a conectar con esperas crecientes. Una conexión que no saluda (el servidor
 * arrancando, un token caducado) se da por rota, y mientras no haya canal cada reintento descarga
 * por HTTP: los mensajes siguen llegando y la sesión se renueva para el intento siguiente. `wake`
 * es para cuando la app vuelve a primer plano: el sistema puede haber cerrado la conexión sin avisar.
 * `sleep`, para cuando se deja: el servidor ha de saber ya que toca avisar con la app cerrada (D-287).
 */
export function connectStream(
  getToken: () => string | null,
  onEnvelopes: () => void,
): { close: () => void; wake: () => void; sleep: () => void } {
  let socket: WebSocket | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let asleep = false;

  const drop = () => {
    clearTimeout(watchdog);
    const stale = socket;
    socket = null;
    if (stale) {
      stale.onclose = null;
      stale.onmessage = null;
      stale.close();
    }
  };

  const retry = (greeted: boolean) => {
    if (closed || asleep) return;
    drop();
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        // Sin canal desde el intento anterior: lo pendiente se baja por HTTP.
        if (!greeted) onEnvelopes();
        open();
      },
      RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)],
    );
  };

  const open = () => {
    const token = getToken();
    if (closed || asleep || !token) return;
    let greeted = false;
    const current = new WebSocket(streamUrl());
    socket = current;
    current.onopen = () => current.send(JSON.stringify({ type: 'auth', accessToken: token }));
    current.onmessage = (event) => {
      if (!isServerMessage(event.data)) return;
      greeted = true;
      clearTimeout(watchdog);
      attempt = 0;
      // Al conectar también se descarga: lo que llegó mientras no había conexión.
      onEnvelopes();
    };
    current.onclose = () => retry(greeted);
    watchdog = setTimeout(() => retry(false), READY_WAIT_MS);
  };

  open();
  return {
    close: () => {
      closed = true;
      clearTimeout(timer);
      drop();
    },
    sleep: () => {
      asleep = true;
      clearTimeout(timer);
      drop();
    },
    wake: () => {
      asleep = false;
      onEnvelopes();
      if (closed || socket?.readyState === WebSocket.OPEN) return;
      clearTimeout(timer);
      attempt = 0;
      drop();
      open();
    },
  };
}
