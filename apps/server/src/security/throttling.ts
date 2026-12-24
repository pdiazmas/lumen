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
import type { Request } from 'express';
import type { AuthedRequest } from './auth';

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

/** Solo la IP: para rutas sin sesión, donde un token inventado no debe abrir un contador nuevo. */
export const byIp = (req: Record<string, unknown>) => `ip:${(req as unknown as Request).ip}`;

const sessionOrIp = async (req: Record<string, unknown>) =>
  (await sessionKey(req as unknown as Request)) ?? `ip:${(req as unknown as Request).ip}`;

/**
 * Límites de peticiones (SEC-12, SEC-30). `default` cuenta por sesión, o por IP sin sesión, y es el
 * que ajusta cada ruta con `@Throttle`. `ip` pone un techo por IP aunque se repartan las peticiones
 * entre muchas sesiones.
 */
export function throttlers(perMinute: number): ThrottlerOptions[] {
  return [
    { name: 'default', ttl: 60_000, limit: perMinute, getTracker: sessionOrIp },
    {
      name: 'ip',
      ttl: 60_000,
      limit: perMinute * SESSIONS_PER_IP,
      getTracker: byIp,
    },
  ];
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
    const accountId = principalOf(request.context)!.accountId;
    return super.handleRequest({ ...request, getTracker: async () => `a:${accountId}` });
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
    const { isBlocked } = await this.storage.increment(
      `perfiles:${principal.accountId}`,
      HOUR_MS,
      PROFILE_READS_PER_HOUR,
      HOUR_MS,
      'perfiles',
    );
    if (isBlocked) throw new LumenError('RATE_LIMITED');
    return true;
  }
}

/** Rutas que muestran perfiles o el grafo social. */
export const ProfileReads = () => UseGuards(ProfileReadsGuard);
