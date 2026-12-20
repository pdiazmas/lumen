import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LumenError } from '@lumen/contracts';
import type { Request } from 'express';
import { IS_PUBLIC } from './decorators';

export interface Principal {
  userId: string;
  sessionId: string;
  deviceId: string;
}

/**
 * Verifica el token de acceso. La implementación real (passkeys, tokens de vida corta ligados al
 * dispositivo, SEC-09 y SEC-10) llega en la fase 1. Hasta entonces el verificador por defecto
 * rechaza todo: ninguna ruta privada es accesible.
 */
export interface AuthVerifier {
  verify(token: string): Promise<Principal | null>;
}
export const AUTH_VERIFIER = Symbol('AUTH_VERIFIER');

export class DenyAllVerifier implements AuthVerifier {
  async verify(): Promise<null> {
    return null;
  }
}

export type AuthedRequest = Request & { principal?: Principal };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_VERIFIER) private readonly verifier: AuthVerifier,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization ?? '';
    const match = /^Bearer ([A-Za-z0-9._~+/-]{16,4096}=*)$/.exec(header);
    if (!match) throw new LumenError('UNAUTHENTICATED');
    const principal = await this.verifier.verify(match[1]!);
    if (!principal) throw new LumenError('UNAUTHENTICATED');
    req.principal = principal;
    return true;
  }
}
