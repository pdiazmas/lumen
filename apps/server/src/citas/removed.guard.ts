import type { Citas } from '@lumen/citas';
import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from '../security/auth';
import { ALLOW_UNVERIFIED } from '../security/decorators';
import { CITAS } from './tokens';

/**
 * Un perfil retirado por moderación no usa Citas (SEG-63): ni descubre, ni da «me gusta», ni sube
 * fotos, ni cambia ajustes. Solo le quedan las rutas que ya funcionan sin verificación: ver su
 * estado y las de su propio perfil, que responden por sí mismas.
 */
@Injectable()
export class RemovedProfileGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CITAS) private readonly citas: Citas,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const own = this.reflector.getAllAndOverride<boolean>(ALLOW_UNVERIFIED, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const { principal } = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!own && principal) await this.citas.profiles.assertActive(principal.accountId);
    return true;
  }
}
