import { hash, initCrypto } from '@lumen/crypto';
import { CanActivate, ExecutionContext, Injectable, UseGuards } from '@nestjs/common';
import { LumenError } from '@lumen/contracts';
import {
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import { isIPv6 } from 'node:net';
import type { AuthedRequest } from './auth';
import { CONFIRMED } from './decorators';

/** Cuántas sesiones distintas caben detrás de una misma IP (redes móviles, oficinas, NAT). */
const SESSIONS_PER_IP = 10;
const HOUR_MS = 3_600_000;

/** Perfiles, búsquedas y listas de seguidores que puede leer una sesión en una hora (SEC-30). */
export const PROFILE_READS_PER_HOUR = 600;

/** La sesión que hace la petición, sin guardar el token: su resumen, o nada si no trae sesión. */
async function sessionKey(req: Request): Promise<string | null> {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (!token) return null;
  await initCrypto();
  return `s:${Buffer.from(hash(token)).toString('base64url')}`;
}

/**
 * La red desde la que llega una petición. En IPv6 una casa tiene un /64 entero: contar por dirección
 * completa dejaría estrenar contador en cada petición.
 */
export function networkOf(ip = ''): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped || !isIPv6(ip)) return mapped ?? ip;
  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const groups = (part: string) => (part ? part.split(':') : []);
  const missing = tail === undefined ? 0 : 8 - groups(head).length - groups(tail).length;
  const all = [...groups(head), ...Array<string>(missing).fill('0'), ...groups(tail ?? '')];
  return `${all
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

/** Solo la red: para rutas sin sesión, donde un token inventado no debe abrir un contador nuevo. */
export const byIp = (req: Record<string, unknown>) =>
  `ip:${networkOf((req as unknown as Request).ip)}`;

const sessionOrIp = async (req: Record<string, unknown>) =>
  (await sessionKey(req as unknown as Request)) ?? byIp(req);

/**
 * Límites de peticiones (SEC-12, SEC-30). `default` cuenta por sesión, o por IP sin sesión, y es el
 * que ajusta cada ruta con `@Throttle`. `ip` pone un techo por IP aunque se repartan las peticiones
 * entre muchas sesiones, y va primero: pasado ese techo, un token inventado ya no abre contador.
 */
export function throttlers(perMinute: number): ThrottlerOptions[] {
  return [
    { name: 'ip', ttl: 60_000, limit: perMinute * SESSIONS_PER_IP, getTracker: byIp },
    { name: 'default', ttl: 60_000, limit: perMinute, getTracker: sessionOrIp },
  ];
}

/** El rechazo de un contador, con lo que falta para que deje pasar; nada si aún hay sitio. */
const limited = (count: Awaited<ReturnType<ThrottlerStorage['increment']>>) =>
  count.isBlocked
    ? new LumenError('RATE_LIMITED', undefined, undefined, count.timeToBlockExpire)
    : undefined;

/** Rutas distintas que una red puede agotar a la vez antes de que se deje de leer lo que manda. */
const ROUTES_PER_IP = 5;

/**
 * Un mensaje a un grupo son dos peticiones por miembro: con el techo de todos, unos pocos grupos
 * dejaban a una oficina entera sin LUMEN (R5B-04). El chat cuenta aparte y más alto que sus rutas.
 */
const isChat = (path: string) => /^\/v1\/messaging\/(devices|keys|messages)(\/|$)/.test(path);
const CHAT_FACTOR = 4;

/**
 * Techo por red para todas las rutas juntas, antes de leer el cuerpo: los demás límites van después y
 * no protegen de quien solo manda megas o JSON roto.
 */
export function floodGate(storage: ThrottlerStorage, perMinute: number) {
  const limit = perMinute * SESSIONS_PER_IP * ROUTES_PER_IP;
  return async (req: Request, _res: Response, next: NextFunction) => {
    const [name, max] = isChat(req.path) ? ['chat', limit * CHAT_FACTOR] : ['todo', limit];
    const key = `${name}:${networkOf(req.ip)}`;
    next(limited(await storage.increment(key, 60_000, max, 60_000, name)));
  };
}

/**
 * El primer recuento, antes de saber quién es. Una acción delicada contesta primero «confirma que
 * eres tú»: esa respuesta no gasta el límite propio de la ruta (tres descargas por hora), que se
 * cuenta por cuenta una vez confirmado; aquí vale el general (PRO9-02).
 */
@Injectable()
export class RequestThrottlerGuard extends ThrottlerGuard {
  protected override async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const { context, throttler } = request;
    const targets = [context.getHandler(), context.getClass()];
    if (throttler.name !== 'default' || !this.reflector.getAllAndOverride(CONFIRMED, targets))
      return super.handleRequest(request);
    const [limit, ttl] = [throttler.limit as number, throttler.ttl as number];
    return super.handleRequest({ ...request, limit, ttl, blockDuration: ttl });
  }
}

const principalOf = (ctx: ExecutionContext) =>
  ctx.switchToHttp().getRequest<AuthedRequest>().principal;

/**
 * Los mismos límites de cada ruta, contados otra vez por cuenta una vez se sabe quién es. El primer
 * recuento va antes de autenticar y solo conoce el token: renovar la sesión o abrir otra daba un
 * contador nuevo y los límites por hora (exportar datos, inscribirse, denunciar) no limitaban.
 */
@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected override async shouldSkip(ctx: ExecutionContext): Promise<boolean> {
    return !principalOf(ctx);
  }

  protected override async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    // El techo por IP ya se contó antes de autenticar.
    if (request.throttler.name !== 'default') return true;
    const { accountId, sessionId, frozen } = principalOf(request.context)!;
    // Congelada, puede haber dos personas dentro: el ladrón no gasta los intentos de su dueño.
    const key = frozen ? `a:${accountId}:${sessionId}` : `a:${accountId}`;
    return super.handleRequest({ ...request, getTracker: async () => key });
  }
}

/**
 * Cuenta las lecturas de perfiles, búsquedas y listas de seguidores de cada cuenta, juntas y por
 * hora (SEC-30): una persona lee unos cientos; quien extrae datos en masa, miles. Va detrás de la
 * autenticación para contar por cuenta y no por sesión.
 */
@Injectable()
export class ProfileReadsGuard implements CanActivate {
  constructor(@InjectThrottlerStorage() private readonly storage: ThrottlerStorage) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const principal = ctx.switchToHttp().getRequest<AuthedRequest>().principal;
    if (!principal) return true;
    const reached = limited(
      await this.storage.increment(
        `perfiles:${principal.accountId}`,
        HOUR_MS,
        PROFILE_READS_PER_HOUR,
        HOUR_MS,
        'perfiles',
      ),
    );
    if (reached) throw reached;
    return true;
  }
}

/** Rutas que muestran perfiles o el grafo social. */
export const ProfileReads = () => UseGuards(ProfileReadsGuard);

/** Archivos que puede estar subiendo a la vez una cuenta: la app los manda de uno en uno. */
const UPLOADS_AT_ONCE = 3;
const uploading = new Map<string, number>();

/**
 * Los límites por hora no miran lo que está a medias: unas cuantas subidas lentas de una sola cuenta
 * llenarían el disco de paso del servidor (REP-02).
 */
@Injectable()
export class UploadSlotsGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const accountId = principalOf(ctx)?.accountId;
    if (!accountId) return true;
    const current = uploading.get(accountId) ?? 0;
    if (current >= UPLOADS_AT_ONCE) throw new LumenError('RATE_LIMITED');
    const res = ctx.switchToHttp().getResponse<Response>();
    // Se fue mientras se comprobaba su sesión: su `close` ya pasó y nadie soltaría el hueco (RES-01).
    if (res.closed) return false;
    uploading.set(accountId, current + 1);
    res.once('close', () => {
      const left = uploading.get(accountId)! - 1;
      if (left) uploading.set(accountId, left);
      else uploading.delete(accountId);
    });
    return true;
  }
}

/** Rutas que guardan en disco lo que llega antes de tratarlo. */
export const FileUpload = () => UseGuards(UploadSlotsGuard);
