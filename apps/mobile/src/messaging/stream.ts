import { StreamServerMessageSchema } from '@lumen/contracts';
import { API_URL } from '@/api/client';

const STREAM_PATH = '/v1/messaging/stream';
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

function isServerMessage(data: unknown): boolean {
  try {
    return StreamServerMessageSchema.safeParse(JSON.parse(String(data))).success;
  } catch {
    return false;
  }
}

/**
 * Aviso en tiempo real de que hay sobres nuevos. No transporta mensajes: solo despierta a la app
 * para que los descargue. El token va en el primer mensaje, nunca en la URL (regla de código 9).
 * Si se corta, vuelve a conectar con esperas crecientes.
 */
export function connectStream(getToken: () => string | null, onEnvelopes: () => void): () => void {
  let socket: WebSocket | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const open = () => {
    const token = getToken();
    if (closed || !token) return;
    socket = new WebSocket(API_URL.replace(/^http/, 'ws') + STREAM_PATH);
    socket.onopen = () => socket?.send(JSON.stringify({ type: 'auth', accessToken: token }));
    socket.onmessage = (event) => {
      if (!isServerMessage(event.data)) return;
      attempt = 0;
      // Al conectar también se descarga: lo que llegó mientras no había conexión.
      onEnvelopes();
    };
    socket.onclose = () => {
      if (closed) return;
      timer = setTimeout(open, RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)]);
    };
  };

  open();
  return () => {
    closed = true;
    clearTimeout(timer);
    socket?.close();
  };
}
