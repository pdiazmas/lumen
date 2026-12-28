import { CanActivate, ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LumenError, type Pillar } from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { IDENTITY } from '../identity/tokens';
import type { AuthedRequest } from './auth';
import { ALLOW_UNVERIFIED, PILLAR } from './decorators';

/** Pilares que solo funcionan con la edad verificada en el Núcleo (NUC-06). */
export const ADULT_PILLARS: ReadonlySet<Pillar> = new Set<Pillar>(['banco', 'citas', 'trabajo']);

/**
 * Verificación de edad en cada petición de Banco, Citas y Trabajo (NUC-06). Va detrás de la
 * autenticación y se consulta siempre: si el personal retira la verificación, el pilar deja de
 * funcionar en la siguiente petición. Las rutas con `@AllowUnverified()` (ver el estado, empezar
 * el alta, retirar lo propio) son la excepción.
 */
@Injectable()
export class AdultGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    // Un servidor montado sin identidad (pruebas de arranque) no tiene a quién preguntar: se deniega.
    @Optional() @Inject(IDENTITY) private readonly identity?: Identity,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const pillar = this.reflector.getAllAndOverride<Pillar | undefined>(PILLAR, targets);
    if (!pillar || !ADULT_PILLARS.has(pillar)) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_UNVERIFIED, targets)) return true;
    const { principal } = ctx.switchToHttp().getRequest<AuthedRequest>();
    // Sin sesión solo se llega aquí por una ruta pública: no hay cuenta que comprobar.
    if (!principal) return true;
    if (!this.identity) throw new LumenError('FORBIDDEN');
    await this.identity.verification.assertVerified(principal.accountId);
    return true;
  }
}
