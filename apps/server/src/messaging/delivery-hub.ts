import { StreamClientMessageSchema, type StreamServerMessage } from '@lumen/contracts';
import type { DeliveryNotifier, Messaging } from '@lumen/messaging';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AuthVerifier } from '../security/auth';

const AUTH_TIMEOUT_MS = 5_000;
const MAX_MESSAGE_BYTES = 1_024;
/** Cada cuánto se comprueba que el otro lado sigue ahí; también evita que un proxy corte por inactividad. */
const HEARTBEAT_MS = 25_000;
export const STREAM_PATH = '/v1/messaging/stream';

/**
 * Aviso en tiempo real de sobres nuevos. El canal solo dice «hay algo»: el dispositivo lo descarga
 * por HTTP. El token llega en el primer mensaje, nunca en la URL, y se cierra si tarda.
 */
export class DeliveryHub implements DeliveryNotifier {
  private readonly sockets = new Map<string, Set<WebSocket>>();
  private server: WebSocketServer | null = null;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private readonly silent = new WeakSet<WebSocket>();

  notify(accountId: string, deviceId: number): void {
    for (const socket of this.sockets.get(`${accountId}.${deviceId}`) ?? []) {
      this.sendTo(socket, { type: 'envelopes' });
    }
  }

  attach(
    http: Server,
    verifier: AuthVerifier,
    messaging: Messaging,
    allowedOrigins: string[],
  ): void {
    this.server = new WebSocketServer({
      server: http,
      path: STREAM_PATH,
      maxPayload: MAX_MESSAGE_BYTES,
      // Un navegador, solo desde los orígenes permitidos. La app de iOS manda como Origin el del
      // propio servidor (o ninguno): ese no viene de otra web. El token va en el primer mensaje.
      verifyClient: ({ origin, req }: { origin?: string; req: IncomingMessage }) =>
        !origin || allowedOrigins.includes(origin) || sameHost(origin, req.headers.host),
    });
    this.server.on('connection', (socket) => {
      // Un marco roto o demasiado grande emite `error`: sin nadie que lo escuche, Node cierra el
      // proceso entero, y para mandarlo no hace falta ni cuenta (SRV-01).
      socket.on('error', () => socket.terminate());
      socket.on('pong', () => this.silent.delete(socket));
      this.accept(socket, verifier, messaging);
    });
    this.heartbeat = setInterval(() => this.checkAlive(), HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  /** Quien no contestó al ping anterior se da por caído: su app volverá a conectar y descargará. */
  private checkAlive(): void {
    for (const socket of this.server?.clients ?? []) {
      if (this.silent.has(socket)) {
        socket.terminate();
        continue;
      }
      this.silent.add(socket);
      socket.ping();
    }
  }

  /** Corta todos los canales: quien estuviera conectado vuelve a conectar (con otro proceso, si este para). */
  close(): void {
    clearInterval(this.heartbeat);
    this.server?.clients.forEach((s) => s.terminate());
    this.server?.close();
  }

  private accept(socket: WebSocket, verifier: AuthVerifier, messaging: Messaging) {
    const timer = setTimeout(() => socket.close(4401, 'auth'), AUTH_TIMEOUT_MS);
    socket.once('close', () => clearTimeout(timer));
    socket.once('message', async (data) => {
      clearTimeout(timer);
      try {
        const message = StreamClientMessageSchema.parse(JSON.parse(String(data)));
        const principal = await verifier.verify(message.accessToken);
        if (!principal || principal.frozen) throw new Error('auth');
        const device = await messaging.devices.requireOwn(principal);
        this.register(`${device.accountId}.${device.deviceId}`, socket);
        this.sendTo(socket, { type: 'ready' });
      } catch {
        socket.close(4401, 'auth');
      }
    });
  }

  private register(key: string, socket: WebSocket) {
    // Se fue mientras se comprobaba el token: su `close` ya pasó y nadie lo quitaría de la lista.
    if (socket.readyState !== socket.OPEN) return;
    const set = this.sockets.get(key) ?? new Set<WebSocket>();
    set.add(socket);
    this.sockets.set(key, set);
    socket.on('message', () => socket.close(4400, 'unexpected'));
    socket.on('close', () => {
      set.delete(socket);
      if (!set.size) this.sockets.delete(key);
    });
  }

  private sendTo(socket: WebSocket, message: StreamServerMessage) {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }
}

function sameHost(origin: string, host: string | undefined): boolean {
  try {
    return host !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}
