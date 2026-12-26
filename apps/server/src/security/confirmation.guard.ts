import { CanActivate, ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Identity } from '@lumen/identity';
import { APP_CONFIG, type AppConfig } from '../config';
import { IDENTITY } from '../identity/tokens';
import type { AuthedRequest } from './auth';
import { CONFIRMED, type ConfirmWhen } from './decorators';

/**
 * Acciones delicadas (borrar la cuenta, quitar el segundo paso o una passkey) solo con la
 * identidad confirmada hace poco (EST-60, SEG-03): una sesión robada no basta. Se enciende con
 * `CONFIRM_SENSITIVE_ACTIONS`; por defecto, solo en producción.
 */
@Injectable()
export class ConfirmationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(IDENTITY) private readonly identity?: Identity,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.config.confirmSensitive || !this.identity) return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isSensitive = this.reflector.getAllAndOverride<ConfirmWhen | undefined>(
      CONFIRMED,
      targets,
    );
    const { principal, body } = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (principal && isSensitive?.(body)) await this.identity.confirmation.assertRecent(principal);
    return true;
  }
}
