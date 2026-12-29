import { StreamClientMessageSchema, type StreamServerMessage } from '@lumen/contracts';
import type { AwayMessage, DeliveryNotifier, Messaging } from '@lumen/messaging';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AuthVerifier } from '../security/auth';
import { Logger } from '@nestjs/common';
import { openStreams } from '../observability/metrics';
import { isUnavailable } from '../security/errors';
import { safeError } from '../security/logging';
import { networkOf } from '../security/throttling';

const AUTH_TIMEOUT_MS = 5_000;
const MAX_MESSAGE_BYTES = 1_024;
/** Cada cuánto se comprueba que el otro lado sigue ahí; también evita que un proxy corte por inactividad. */
const HEARTBEAT_MS = 25_000;
/** Un móvil usa un canal; se dejan dos más por si la red lo ha dejado colgado al reconectar. */
const MAX_PER_DEVICE = 3;
/** Lo que se espera a que el otro lado confirme el cierre antes de cortar. */
const CLOSE_GRACE_MS = 3_000;
/** Canales de una misma red que aún no han dicho de quién son. */
const MAX_ANONYMOUS_PER_NETWORK = 20;
/** Un canal no dura más que esto: la app reconecta y se vuelve a comprobar su sesión. */
const MAX_AGE_MS = 3_600_000;
export const STREAM_PATH = '/v1/messaging/stream';
const logger = new Logger('Avisos en directo');

/**
 * Aviso en tiempo real de sobres nuevos. El canal solo dice «hay algo»: el dispositivo lo descarga
 * por HTTP. El token llega en el primer mensaje, nunca en la URL, y se cierra si tarda.
 */
export class DeliveryHub implements DeliveryNotifier {
  private readonly sockets = new Map<string, Set<WebSocket>>();
  /** Canales sin identificar de cada red. */
  private readonly anonymous = new Map<string, number>();
  private server: WebSocketServer | null = null;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private readonly silent = new WeakSet<WebSocket>();

  /** Qué hacer con un mensaje para un móvil que no está conectado (NUC-16). */
  onAway: (message: AwayMessage) => void = () => undefined;

  notify(accountId: string, deviceId: number, away?: AwayMessage): void {
    const sockets = this.sockets.get(`${accountId}.${deviceId}`);
    for (const socket of sockets ?? []) this.sendTo(socket, { type: 'envelopes' });
    if (!sockets?.size && away) this.onAway(away);
  }

  /**
   * Corta los canales de una cuenta cuando se cierra alguna de sus sesiones: los de las que siguen
   * abiertas vuelven a conectar solos y los demás ya no pueden.
   */
  drop(accountId: string): void {
    for (const [device, sockets] of this.sockets) {
      if (device.startsWith(`${accountId}.`)) sockets.forEach((socket) => socket.terminate());
    }
  }

  attach(
    http: Server,
    verifier: AuthVerifier,
    messaging: Messaging,
    allowedOrigins: string[],
    trustedProxies = 0,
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
    this.server.on('connection', (socket, req) => {
      // Un marco roto o demasiado grande emite `error`: sin nadie que lo escuche, Node cierra el
      // proceso entero, y para mandarlo no hace falta ni cuenta (SRV-01).
      socket.on('error', () => socket.terminate());
      socket.on('pong', () => this.silent.delete(socket));
      const identified = this.countAnonymous(socket, networkOf(clientIp(req, trustedProxies)));
      if (identified) this.accept(socket, verifier, messaging, identified);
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

  /**
   * Apunta un canal que aún no ha dicho de quién es y devuelve cómo darlo por identificado. Por
   * encima del tope de su red lo cierra: abrir canales no pide cuenta.
   */
  private countAnonymous(socket: WebSocket, network: string): (() => void) | null {
    const waiting = this.anonymous.get(network) ?? 0;
    if (waiting >= MAX_ANONYMOUS_PER_NETWORK) {
      socket.close(4429, 'busy');
      return null;
    }
    this.anonymous.set(network, waiting + 1);
    let counted = true;
    const release = () => {
      if (!counted) return;
      counted = false;
      const left = this.anonymous.get(network)! - 1;
      if (left) this.anonymous.set(network, left);
      else this.anonymous.delete(network);
    };
    socket.once('close', release);
    return release;
  }

  private accept(
    socket: WebSocket,
    verifier: AuthVerifier,
    messaging: Messaging,
    identified: () => void,
  ) {
    const timer = setTimeout(() => socket.close(4401, 'auth'), AUTH_TIMEOUT_MS);
    socket.once('close', () => clearTimeout(timer));
    socket.once('message', async (data) => {
      clearTimeout(timer);
      try {
        const message = StreamClientMessageSchema.parse(JSON.parse(String(data)));
        const principal = await verifier.verify(message.accessToken);
        if (!principal || principal.frozen || principal.closed) throw new Error('auth');
        const device = await messaging.devices.requireOwn(principal);
        identified();
        this.register(`${device.accountId}.${device.deviceId}`, socket);
        this.sendTo(socket, { type: 'ready' });
      } catch (error) {
        if (!isUnavailable(error)) return socket.close(4401, 'auth');
        logger.warn({ error: safeError(error) }, 'No se ha podido comprobar la sesión de un canal');
        socket.close(1013, 'unavailable');
      }
    });
  }

  private register(key: string, socket: WebSocket) {
    // Se fue mientras se comprobaba el token: su `close` ya pasó y nadie lo quitaría de la lista.
    if (socket.readyState !== socket.OPEN) return;
    const set = this.sockets.get(key) ?? new Set<WebSocket>();
    // El conjunto guarda el orden de llegada: sobra el más antiguo. Sale de la lista ya, sin esperar
    // a que conteste: si no, quien no contesta deja entrar a todos los que lleguen mientras tanto.
    if (set.size >= MAX_PER_DEVICE) {
      const [oldest] = set;
      set.delete(oldest!);
      oldest!.close(4408, 'replaced');
      setTimeout(() => oldest!.terminate(), CLOSE_GRACE_MS).unref();
    }
    set.add(socket);
    this.sockets.set(key, set);
    openStreams.inc();
    socket.once('close', () => openStreams.dec());
    socket.on('message', () => socket.close(4400, 'unexpected'));
    const expiry = setTimeout(() => socket.close(4408, 'expired'), MAX_AGE_MS).unref();
    socket.on('close', () => {
      clearTimeout(expiry);
      set.delete(socket);
      if (!set.size && this.sockets.get(key) === set) this.sockets.delete(key);
    });
  }

  private sendTo(socket: WebSocket, message: StreamServerMessage) {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }
}

/** La IP de quien conecta: la que anotó el último proxy de confianza, igual que en las rutas HTTP. */
function clientIp(req: IncomingMessage, trustedProxies: number): string | undefined {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',');
  const hops = [...forwarded.map((ip) => ip.trim()).filter(Boolean), req.socket.remoteAddress];
  return hops.at(-1 - trustedProxies) ?? hops[0];
}

function sameHost(origin: string, host: string | undefined): boolean {
  try {
    return host !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}
