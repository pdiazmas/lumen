import type { Comida } from '@lumen/comida';
import {
  AdCreateSchema,
  AdEventSchema,
  AdUpdateSchema,
  LumenError,
  REELS_PER_AD,
  type AdCreate,
  type AdEvent,
  type AdUpdate,
  type ReelAds,
  type VenueAds,
} from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import type { Social } from '@lumen/social';
import { Delete, Get, HttpCode, Inject, Optional, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { COMIDA } from '../comida/tokens';
import { CurrentPrincipal, IdParam, perHour, ZodBody, type Principal } from '../http/pillar';
import { IDENTITY } from '../identity/tokens';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';

/** Interruptor de los anuncios en Reels: apagarlo los quita al instante (TRV-18). */
export const REEL_ADS_FLAG = 'social.reel-ads';

const EVENT_THROTTLE = perHour(1000);
const MANAGE_THROTTLE = perHour(60);

/**
 * Anuncios en Reels (EMP-06). Aquí se juntan los tres dueños de los datos: Social (el reel y los
 * gustos), Comida (el producto) y la identidad (el permiso de publicidad personalizada, NUC-24).
 */
@SocialRoutes()
export class SocialAdsController {
  constructor(
    @Inject(SOCIAL) private readonly social: Social,
    @Inject(IDENTITY) private readonly identity: Identity,
    private readonly flags: FlagService,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
  ) {}

  /** Comida si hay anuncios en esta versión; sin ella no hay nada que vender. */
  private shop(): Comida | undefined {
    const on = this.flags.isEnabled(REEL_ADS_FLAG) && this.flags.isPillarEnabled('comida');
    return on ? this.comida : undefined;
  }

  /** La tienda de un restaurante de quien pregunta; lo ajeno responde como lo que no existe. */
  private async ownShop(me: Principal, venueId: string): Promise<Comida> {
    const shop = this.shop();
    if (!shop) throw new LumenError('NOT_FOUND');
    await shop.owners.owned(me.accountId, venueId);
    return shop;
  }

  @Get('reels/ads')
  async forReels(@CurrentPrincipal() me: Principal): Promise<ReelAds> {
    const shop = this.shop();
    if (!shop) return { ads: [], every: REELS_PER_AD };
    return this.social.ads.forReels(me.accountId, {
      personalized: await this.identity.consents.isGranted(me.accountId, 'ads'),
      products: (ids) => shop.restaurants.products(ids, { open: true }),
    });
  }

  @Post('ads/:id/events')
  @HttpCode(204)
  @Throttle(EVENT_THROTTLE)
  record(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(AdEventSchema) body: AdEvent,
  ): Promise<void> {
    return this.social.ads.record(me.accountId, id, body.event);
  }

  @Get('venues/:id/ads')
  async ofVenue(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<VenueAds> {
    const shop = await this.ownShop(me, id);
    return this.social.ads.ofVenue(me.accountId, id, await shop.restaurants.productsOf(id));
  }

  @Post('venues/:id/ads')
  @HttpCode(204)
  @Throttle(MANAGE_THROTTLE)
  async create(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(AdCreateSchema) body: AdCreate,
  ): Promise<void> {
    const shop = await this.ownShop(me, id);
    const products = await shop.restaurants.productsOf(id);
    if (!products.some((product) => product.id === body.productId)) {
      throw new LumenError('NOT_FOUND');
    }
    await this.social.ads.create(me.accountId, id, body);
  }

  @Put('ads/:id')
  @HttpCode(204)
  @Throttle(MANAGE_THROTTLE)
  setActive(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(AdUpdateSchema) body: AdUpdate,
  ): Promise<void> {
    return this.social.ads.setActive(me.accountId, id, body.active);
  }

  @Delete('ads/:id')
  @HttpCode(204)
  @Throttle(MANAGE_THROTTLE)
  remove(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.social.ads.remove(me.accountId, id);
  }
}
