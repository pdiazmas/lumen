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
import type { AdVenue, ProductLookup, Social } from '@lumen/social';
import type { Tienda } from '@lumen/tienda';
import { Delete, Get, HttpCode, Inject, Optional, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { COMIDA } from '../comida/tokens';
import { CurrentPrincipal, IdParam, perHour, ZodBody, type Principal } from '../http/pillar';
import { IDENTITY } from '../identity/tokens';
import { TIENDA } from '../tienda/tokens';
import { LaterFields } from '../http/later-fields';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';

/** Interruptor de los anuncios en Reels: apagarlo los quita al instante (TRV-18). */
export const REEL_ADS_FLAG = 'social.reel-ads';

const EVENT_THROTTLE = perHour(1000);
const MANAGE_THROTTLE = perHour(60);

/**
 * Anuncios en Reels (EMP-06). Aquí se juntan los dueños de los datos: Social (el reel y los
 * gustos), Comida y la Tienda (el producto) y la identidad (el permiso de publicidad personalizada, NUC-24).
 */
@SocialRoutes()
@LaterFields('alt', 'photoId', 'shippingCents')
export class SocialAdsController {
  constructor(
    @Inject(SOCIAL) private readonly social: Social,
    @Inject(IDENTITY) private readonly identity: Identity,
    private readonly flags: FlagService,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
    @Optional() @Inject(TIENDA) private readonly tienda?: Tienda,
  ) {}

  /** Los pilares que venden y están encendidos; con los anuncios apagados, ninguno. */
  private sellers(): { comida?: Comida; tienda?: Tienda } {
    if (!this.flags.isEnabled(REEL_ADS_FLAG)) return {};
    return {
      comida: this.flags.isPillarEnabled('comida') ? this.comida : undefined,
      tienda: this.flags.isPillarEnabled('tienda') ? this.tienda : undefined,
    };
  }

  /** El negocio de quien pregunta y lo que vende; lo ajeno responde como lo que no existe. */
  private async ownVenue(me: Principal, id: string): Promise<AdVenue> {
    const { comida, tienda } = this.sellers();
    if ((await tienda?.seller.shop(me.accountId))?.id === id) {
      return {
        id,
        kind: 'producto',
        products: await tienda!.catalog.promoted({ shopId: id }),
        offSale: await tienda!.catalog.unsold(id),
        salesOf: (adIds) => tienda!.orders.salesOfAds(adIds),
      };
    }
    if (!comida) throw new LumenError('NOT_FOUND');
    await comida.owners.owned(me.accountId, id);
    return {
      id,
      kind: 'plato',
      products: await comida.restaurants.productsOf(id),
      offSale: await comida.restaurants.unsold(id),
    };
  }

  @LaterFields('consented')
  @Get('reels/ads')
  async forReels(@CurrentPrincipal() me: Principal): Promise<ReelAds> {
    const { comida, tienda } = this.sellers();
    if (!comida && !tienda) return { ads: [], every: REELS_PER_AD };
    const products: ProductLookup = async (ids) =>
      (
        await Promise.all([
          comida?.restaurants.products(ids, { open: true }) ?? [],
          tienda?.catalog.promoted({ ids }) ?? [],
        ])
      ).flat();
    return this.social.ads.forReels(me.accountId, {
      personalized: await this.identity.consents.isGranted(me.accountId, 'ads'),
      products,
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

  @LaterFields('state', 'stopped', 'sales', 'salesCents', 'commissionCents')
  @Get('venues/:id/ads')
  async ofVenue(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<VenueAds> {
    return this.social.ads.ofVenue(me.accountId, await this.ownVenue(me, id));
  }

  @Post('venues/:id/ads')
  @HttpCode(204)
  @Throttle(MANAGE_THROTTLE)
  async create(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(AdCreateSchema) body: AdCreate,
  ): Promise<void> {
    await this.social.ads.create(me.accountId, await this.ownVenue(me, id), body);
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
