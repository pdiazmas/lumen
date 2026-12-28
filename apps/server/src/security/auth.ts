import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LumenError } from '@lumen/contracts';
import type { Request } from 'express';
import { ALLOW_CLOSED, ALLOW_FROZEN, IS_PUBLIC } from './decorators';

export interface Principal {
  accountId: string;
  sessionId: string;
  frozen?: boolean;
  closed?: boolean;
}

/**
 * Verifica el token de acceso. En producción lo hace el módulo de identidad (tokens opacos de vida
 * corta, SEC-09); sin él, el verificador por defecto rechaza todo.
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

/** Forma de una sesión en la cabecera `Authorization`. */
export const BEARER = /^Bearer ([A-Za-z0-9._~+/-]{16,4096}=*)$/;

export type AuthedRequest = Request & { principal?: Principal };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_VERIFIER) private readonly verifier: AuthVerifier,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const flag = (key: string) =>
      this.reflector.getAllAndOverride<boolean>(key, [ctx.getHandler(), ctx.getClass()]);
    if (flag(IS_PUBLIC)) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization ?? '';
    const match = BEARER.exec(header);
    if (!match) throw new LumenError('UNAUTHENTICATED');
    const principal = await this.verifier.verify(match[1]!);
    if (!principal) throw new LumenError('UNAUTHENTICATED');
    if (principal.closed && !flag(ALLOW_CLOSED)) throw new LumenError('ACCOUNT_CLOSED');
    if (principal.frozen && !flag(ALLOW_FROZEN)) throw new LumenError('ACCOUNT_FROZEN');
    req.principal = principal;
    return true;
  }
}

/** Usuario autenticado de la petición. Solo existe en rutas privadas. */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Principal => {
    const principal = ctx.switchToHttp().getRequest<AuthedRequest>().principal;
    if (!principal) throw new LumenError('UNAUTHENTICATED');
    return principal;
  },
);
