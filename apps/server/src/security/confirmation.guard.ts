import { CanActivate, ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Identity } from '@lumen/identity';
import { APP_CONFIG, type AppConfig } from '../config';
import { IDENTITY } from '../identity/tokens';
import type { AuthedRequest, Principal } from './auth';
import { CONFIRMED, type ConfirmWhen } from './decorators';

/**
 * Pide haber confirmado la identidad hace poco. Aparte del guard, para las acciones que solo se sabe
 * si son delicadas tras mirar los datos.
 */
@Injectable()
export class RecentConfirmation {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(IDENTITY) private readonly identity?: Identity,
  ) {}

  async require(principal: Principal): Promise<void> {
    if (this.config.confirmSensitive) await this.identity?.confirmation.assertRecent(principal);
  }
}

/**
 * Acciones delicadas (borrar la cuenta, quitar el segundo paso o una passkey) solo con la
 * identidad confirmada hace poco (EST-60, SEG-03): una sesión robada no basta. Se enciende con
 * `CONFIRM_SENSITIVE_ACTIONS`; por defecto, solo en producción.
 */
@Injectable()
export class ConfirmationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly confirmation: RecentConfirmation,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isSensitive = this.reflector.getAllAndOverride<ConfirmWhen | undefined>(
      CONFIRMED,
      targets,
    );
    const { principal, body } = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (principal && isSensitive?.(body)) await this.confirmation.require(principal);
    return true;
  }
}
