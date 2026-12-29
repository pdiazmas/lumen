import {
  LumenError,
  PushLinkClaimSchema,
  PushTokenSchema,
  type PushLink,
  type PushLinkClaim,
  type PushLinkCode,
  type PushToken,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AUTH_THROTTLE } from '../identity/auth.controller';
import { IDENTITY } from '../identity/tokens';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { Public } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { PushGate } from './push-gate';

/** Avisos con la app cerrada: por Apple o, sin su cuenta de desarrollador, por la web (NUC-16). */
@Controller('v1')
export class PushController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    private readonly gate: PushGate,
  ) {}

  @Put('push-token')
  @HttpCode(204)
  async setPushToken(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PushTokenSchema) body: PushToken,
  ): Promise<void> {
    // Sin avisos configurados no serviría de nada: no se guarda.
    if (this.gate.apns) await this.identity.pushTokens.register(me, body);
  }

  @Get('push-link')
  async link(@CurrentPrincipal() me: Principal): Promise<PushLink> {
    const [target] = await this.identity.pushTokens.targets(me.sessionId);
    // Con la cuenta de Apple los avisos ya llegan a la app: la web sobra.
    return { available: !this.gate.apns && !!this.gate.web, linked: !!target?.webKeys };
  }

  @Post('push-link')
  @HttpCode(200)
  offer(@CurrentPrincipal() me: Principal): Promise<PushLinkCode> {
    this.web();
    return this.identity.pushTokens.offer(me);
  }

  @Delete('push-link')
  @HttpCode(204)
  unlink(@CurrentPrincipal() me: Principal): Promise<void> {
    return this.identity.pushTokens.forget(me.sessionId);
  }

  /** Pública: la llave con la que el navegador reconoce los avisos de este servidor. */
  @Public()
  @Get('push-key')
  key(): { key: string } {
    return { key: this.web().publicKey };
  }

  /** Pública: la web de avisos no tiene sesión, y con el código solo consigue recibirlos. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('push-link/claim')
  @HttpCode(204)
  async claim(@ZodBody(PushLinkClaimSchema) body: PushLinkClaim): Promise<void> {
    this.web();
    const target = await this.identity.pushTokens.claim(body);
    await this.gate.notices?.welcome(target);
  }

  private web() {
    if (!this.gate.web) throw new LumenError('NOT_FOUND');
    return this.gate.web;
  }
}
