import {
  CONCEPT_MAX,
  EventContributionSchema,
  EventCreateSchema,
  EventInviteSchema,
  EventReplySchema,
  LumenError,
  type EventContribution,
  type EventCreate,
  type EventList,
  type EventInvite,
  type EventReply,
  type SocialEvent,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import { FlagService } from '@lumen/flags';
import type { Wallet } from '@lumen/wallet';
import { Delete, Get, HttpCode, Inject, Optional, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { WALLET } from '../banco/tokens';
import { IdParam, perHour } from '../http/routes';
import { ReportForwarder } from '../moderation/forwarder';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { NeedsPillar } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { LaterFields } from '../http/later-fields';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';

/** Invitar es lo que más se presta al abuso: límite bajo. */
const CREATE_THROTTLE = perHour(10);
const REPLY_THROTTLE = perHour(60);
/** Aportar mueve dinero: el mismo límite que el resto de pagos entre pilares. */
const PAY_THROTTLE = perHour(30);

/**
 * Eventos con invitados y bote común (SOC-22). El bote cruza dos pilares y se compone aquí: Social
 * dice a quién va la aportación, la Cartera hace el pago entre personas y Social lo anota.
 */
@SocialRoutes()
@LaterFields('photo')
export class SocialEventsController {
  constructor(
    @Inject(SOCIAL) private readonly social: Social,
    private readonly flags: FlagService,
    private readonly reports: ReportForwarder,
    @Optional() @Inject(WALLET) private readonly wallet?: Wallet,
  ) {}

  @Get('events')
  async list(@CurrentPrincipal() me: Principal): Promise<EventList> {
    return { events: await this.social.events.upcoming(me.accountId) };
  }

  @Post('events')
  @Throttle(CREATE_THROTTLE)
  async create(
    @CurrentPrincipal() me: Principal,
    @ZodBody(EventCreateSchema) body: EventCreate,
  ): Promise<SocialEvent> {
    // Sin Banco no hay bote: mejor decirlo al crear que prometer algo que no se podrá usar.
    const payable = this.wallet && this.flags.isPillarEnabled('banco');
    if (body.pot && !payable) throw new LumenError('PILLAR_DISABLED');
    const event = await this.social.events.create(me.accountId, body);
    await this.reports.screen(
      { origin: 'social', target: 'evento', targetId: event.id, accountId: me.accountId },
      [body.title, body.place, body.description].join('\n'),
    );
    return event;
  }

  @Get('events/:id')
  get(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<SocialEvent> {
    return this.social.events.get(me.accountId, id);
  }

  @Post('events/:id/guests')
  @HttpCode(200)
  @Throttle(CREATE_THROTTLE)
  invite(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(EventInviteSchema) body: EventInvite,
  ): Promise<SocialEvent> {
    return this.social.events.invite(me.accountId, id, [...new Set(body.guests)]);
  }

  @Put('events/:id/reply')
  @Throttle(REPLY_THROTTLE)
  reply(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(EventReplySchema) body: EventReply,
  ): Promise<SocialEvent> {
    return this.social.events.reply(me.accountId, id, body.answer);
  }

  @Delete('events/:id')
  @HttpCode(204)
  @Throttle(REPLY_THROTTLE)
  cancel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.social.events.cancel(me.accountId, id);
  }

  /** Quitarse de un evento al que me han invitado. */
  @Delete('events/:id/invitation')
  @HttpCode(204)
  @Throttle(REPLY_THROTTLE)
  leave(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.social.events.leave(me.accountId, id);
  }

  @Post('events/:id/contributions')
  @NeedsPillar('banco')
  @HttpCode(200)
  @Throttle(PAY_THROTTLE)
  async contribute(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(EventContributionSchema) body: EventContribution,
  ): Promise<SocialEvent> {
    if (!this.wallet) throw new LumenError('PILLAR_DISABLED');
    const paid = await this.pay(this.wallet, me.accountId, id, body);
    return this.social.events.recordContribution(me.accountId, id, {
      id: paid.id,
      amountCents: body.amountCents,
    });
  }

  /** Lo ya pagado con esa clave se anota aunque el evento haya empezado o se haya cancelado. */
  private async pay(
    { payments }: Wallet,
    guestId: string,
    eventId: string,
    { amountCents, idempotencyKey }: EventContribution,
  ): Promise<{ id: string }> {
    const origin = `evento:${eventId}`;
    const done = await payments.findPaid(guestId, idempotencyKey, origin);
    if (done?.amountCents === amountCents) return done;
    const { hostId, title } = await this.social.events.potTarget(guestId, eventId);
    const concept = `Bote: ${title}`.slice(0, CONCEPT_MAX);
    return payments.pay(guestId, { to: hostId, amountCents, concept, idempotencyKey }, { origin });
  }
}
