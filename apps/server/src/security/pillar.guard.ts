import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LumenError, type Pillar } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { PILLAR } from './decorators';

/**
 * Rechaza las rutas de un pilar apagado como si no existieran (404), antes incluso de autenticar,
 * para no revelar qué hay detrás (sección 12 de AGENTS.md).
 */
@Injectable()
export class PillarGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly flags: FlagService,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    const pillar = this.reflector.getAllAndOverride<Pillar | undefined>(PILLAR, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!pillar) return true;
    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const city = req.headers['x-lumen-city'];
    if (!this.flags.isPillarEnabled(pillar, city ? { city } : {}))
      throw new LumenError('PILLAR_DISABLED');
    return true;
  }
}
