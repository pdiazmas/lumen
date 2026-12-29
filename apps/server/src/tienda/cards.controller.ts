import {
  CardSessionCreateSchema,
  LumenError,
  PayoutSetupCreateSchema,
  ProviderReturnSchema,
  type CardSessionCreate,
  type ProviderPage,
  type PayoutSetupCreate,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { CardPayments, Tienda } from '@lumen/tienda';
import { Controller, Get, HttpCode, Inject, Post, Query, Redirect } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, PillarRoute, ZodBody, perHour, type Principal } from '../http/pillar';
import { IDENTITY } from '../identity/tokens';
import { Public } from '../security/decorators';
import { TIENDA } from './tokens';

/** Cada una abre una página en el proveedor. */
const PAGE_THROTTLE = perHour(60);

/** Pagar con tarjeta y cobrar lo vendido, en la edición sin Banco (D-297). */
@Controller('v1/tienda')
@PillarRoute('tienda')
export class TiendaCardsController {
  constructor(
    @Inject(TIENDA) private readonly tienda: Tienda,
    @Inject(IDENTITY) private readonly identity: Identity,
  ) {}

  private cards(): CardPayments {
    if (!this.tienda.cards) throw new LumenError('NOT_FOUND');
    return this.tienda.cards;
  }

  @Post('card-sessions')
  @HttpCode(200)
  @Throttle(PAGE_THROTTLE)
  open(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CardSessionCreateSchema) body: CardSessionCreate,
  ): Promise<ProviderPage> {
    return this.cards().open(me.accountId, body);
  }

  @Post('seller/payout-setup')
  @HttpCode(200)
  @Throttle(PAGE_THROTTLE)
  async setUpPayouts(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PayoutSetupCreateSchema) { back }: PayoutSetupCreate,
  ): Promise<ProviderPage> {
    const cards = this.cards();
    await this.tienda.seller.requireAllowed(me.accountId);
    const contacts = await this.identity.contacts.list(me.accountId);
    const email = contacts.find(({ channel }) => channel === 'email')?.destination;
    if (!email) throw new LumenError('ACCOUNT_NOT_FOUND');
    return cards.setUpPayouts(me.accountId, email, back);
  }

  /** De la página del proveedor a la app. Solo abre pantallas de LUMEN. */
  @Get('provider-return')
  @Public()
  @Redirect()
  back(@Query('to') to: string): { url: string } {
    const path = ProviderReturnSchema.shape.path.safeParse(to);
    return { url: `lumen:/${path.success ? path.data : '/inicio'}` };
  }
}
