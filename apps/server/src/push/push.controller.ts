import {
  LumenError,
  NOTICE_KEY_HEADER,
  NoticeMailboxRequestSchema,
  PushSubscriptionRequestSchema,
  PushTokenSchema,
  WaitingNoticeQuerySchema,
  type NoticeMailbox,
  type NoticeMailboxRequest,
  type PushSubscriptionRequest,
  type PushToken,
  type WaitingNotice,
  type WaitingNoticeQuery,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Get, Headers, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { IDENTITY } from '../identity/tokens';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { Public } from '../security/decorators';
import { ZodBody, ZodQuery } from '../security/validation';
import { PushGate } from './push-gate';

/** Avisos con la app cerrada: por Apple, por Google, por el navegador o recogidos por el móvil (NUC-16). */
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
    // La app ha de saber que por ahí no le llegaría nada: el iPhone entonces los recoge él (D-293).
    const sender = body.via === 'google' ? this.gate.google : this.gate.apns;
    if (!sender) throw new LumenError('NOT_FOUND');
    await this.identity.pushTokens.register(me, body);
  }

  @Put('push-subscription')
  @HttpCode(204)
  async setPushSubscription(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PushSubscriptionRequestSchema) body: PushSubscriptionRequest,
  ): Promise<void> {
    this.web();
    await this.identity.pushTokens.registerBrowser(me, body);
  }

  /** Pública: la llave con la que el navegador reconoce los avisos de este servidor. */
  @Public()
  @Get('push-key')
  key(): { key: string } {
    return { key: this.web().publicKey };
  }

  /** Sin la cuenta de Apple, el iPhone recoge sus avisos (D-293). */
  @Post('notice-mailbox')
  @HttpCode(200)
  openMailbox(
    @CurrentPrincipal() me: Principal,
    @ZodBody(NoticeMailboxRequestSchema) body: NoticeMailboxRequest,
  ): Promise<NoticeMailbox> {
    return this.identity.pushTokens.openMailbox(me, body);
  }

  /** Pública: lo pregunta el iPhone sin abrir la app, y su llave solo sirve para esto. */
  @Public()
  @Get('notice-mailbox')
  async waiting(
    @Headers(NOTICE_KEY_HEADER) key: string | undefined,
    @ZodQuery(WaitingNoticeQuerySchema) { after }: WaitingNoticeQuery,
  ): Promise<WaitingNotice> {
    const target = await this.identity.pushTokens.mailbox(key ?? '');
    // Con el servidor recién despierto, la ronda de avisos aún no ha pasado.
    await this.gate.notices?.tell(target);
    return this.identity.pushTokens.waiting(target.sessionId, new Date(after));
  }

  private web() {
    if (!this.gate.web) throw new LumenError('NOT_FOUND');
    return this.gate.web;
  }
}
