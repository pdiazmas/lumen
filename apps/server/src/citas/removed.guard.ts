import type { Citas } from '@lumen/citas';
import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from '../security/auth';
import { ALLOW_UNVERIFIED } from '../security/decorators';
import { CITAS } from './tokens';

/** Rutas de Citas que siguen abiertas con el perfil retirado. */
export const ALLOW_REMOVED = 'lumen:citas-allow-removed';
export const AllowRemoved = () => SetMetadata(ALLOW_REMOVED, true);

/**
 * Un perfil retirado por moderación no usa Citas (SEG-63): ni descubre, ni da «me gusta», ni sube
 * fotos, ni cambia ajustes. Solo le quedan las rutas que ya funcionan sin verificación (ver su
 * estado y las de su propio perfil, que responden por sí mismas) y las de protegerse: denunciar y
 * deshacer un match, por si la retirada fue un error o le siguen molestando.
 */
@Injectable()
export class RemovedProfileGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CITAS) private readonly citas: Citas,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const own =
      this.reflector.getAllAndOverride<boolean>(ALLOW_UNVERIFIED, targets) ||
      this.reflector.getAllAndOverride<boolean>(ALLOW_REMOVED, targets);
    const { principal } = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!own && principal) await this.citas.profiles.assertActive(principal.accountId);
    return true;
  }
}
