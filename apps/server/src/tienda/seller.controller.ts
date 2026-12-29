import {
  OrderDisputeSchema,
  ProductActiveSchema,
  ProductInputSchema,
  ReturnAddressSchema,
  SalesQuerySchema,
  ShipmentSchema,
  ShopInputSchema,
  ShopPauseSchema,
  type OrderDispute,
  type OwnProduct,
  type ProductActive,
  type ProductInput,
  type ProductPhoto,
  type ReturnAddress,
  type SalesQuery,
  type SellerOrder,
  type SellerOrderPage,
  type SellerPanel,
  type Shipment,
  type Shop,
  type ShopInput,
  type ShopPause,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import type { Tienda } from '@lumen/tienda';
import { Controller, Get, HttpCode, Inject, Post, Put, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { LaterFields } from '../http/later-fields';
import {
  CurrentPrincipal,
  IdParam,
  PillarRoute,
  ZodBody,
  ZodQuery,
  perHour,
  type Principal,
} from '../http/pillar';
import type { ReportedTarget } from '@lumen/moderation';
import { ReportForwarder } from '../moderation/forwarder';
import { AllowClosed, WhilePaused } from '../security/decorators';
import { FileUpload } from '../security/throttling';
import { LATER_ORDER_FIELDS } from './later-order-fields';
import { TIENDA } from './tokens';

const SHOP_THROTTLE = perHour(20);
const PRODUCT_THROTTLE = perHour(120);
/** Las fotos se vuelven a codificar: cuestan CPU. */
const PHOTO_THROTTLE = perHour(200);
const ORDER_THROTTLE = perHour(300);

/** La Tienda vista por quien vende: su tienda, sus productos y sus pedidos (TIE-07 a TIE-10). */
@Controller('v1/tienda/seller')
@PillarRoute('tienda')
export class TiendaSellerController {
  constructor(
    @Inject(TIENDA) private readonly tienda: Tienda,
    private readonly reports: ReportForwarder,
  ) {}

  @LaterFields(
    ...LATER_ORDER_FIELDS,
    'needs',
    'payAt',
    'problemPercent',
    'paused',
    'shopRemoved',
    'business',
  )
  @Get()
  @WhilePaused()
  @AllowClosed()
  panel(@CurrentPrincipal() me: Principal): Promise<SellerPanel> {
    return this.tienda.seller.panel(me.accountId);
  }

  @LaterFields('problemPercent', 'paused')
  @Put('shop')
  @WhilePaused()
  @Throttle(SHOP_THROTTLE)
  async saveShop(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ShopInputSchema) body: ShopInput,
  ): Promise<Shop> {
    const shop = await this.tienda.seller.saveShop(me.accountId, body);
    await this.reports.screen(
      { origin: 'tienda', target: 'tienda', targetId: shop.id, accountId: me.accountId },
      `${body.name}\n${body.description}`,
    );
    return shop;
  }

  /** También con la cuenta cerrada: si no, le devuelven el dinero a quien compró sin recuperar nada. */
  @Put('return-address')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(204)
  @Throttle(SHOP_THROTTLE)
  saveReturnAddress(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ReturnAddressSchema) { returnAddress }: ReturnAddress,
  ): Promise<void> {
    return this.tienda.seller.saveReturnAddress(me.accountId, returnAddress);
  }

  /** Vacaciones: la tienda deja de vender y sus pedidos siguen su curso. */
  @Put('pause')
  @WhilePaused()
  @HttpCode(204)
  @Throttle(SHOP_THROTTLE)
  pause(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ShopPauseSchema) { paused }: ShopPause,
  ): Promise<void> {
    return this.tienda.seller.pause(me.accountId, paused);
  }

  /** Todas las ventas, por páginas: el panel solo lleva lo pendiente y las últimas. */
  @Get('orders')
  @WhilePaused()
  @AllowClosed()
  sales(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(SalesQuerySchema) query: SalesQuery,
  ): Promise<SellerOrderPage> {
    return this.tienda.seller.sales(me.accountId, query);
  }

  /** Una sola, para llegar a ella desde un aviso o desde el movimiento con que se cobró. */
  @Get('orders/:id')
  @WhilePaused()
  @AllowClosed()
  sale(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<SellerOrder> {
    return this.tienda.seller.sale(me.accountId, id);
  }

  /** Foto en bruto: el servidor la limpia y la vuelve a codificar (SEC-31). */
  @Put('media/photo')
  @FileUpload()
  @Throttle(PHOTO_THROTTLE)
  uploadPhoto(@CurrentPrincipal() me: Principal, @Req() req: Request): Promise<ProductPhoto> {
    return this.tienda.photos.upload(me.accountId, req);
  }

  @Get('products/:id')
  product(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<OwnProduct> {
    return this.tienda.seller.product(me.accountId, id);
  }

  @Post('products')
  @HttpCode(204)
  @Throttle(PRODUCT_THROTTLE)
  addProduct(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ProductInputSchema) body: ProductInput,
  ): Promise<void> {
    return this.saveProduct(me.accountId, uuidv7(), body);
  }

  /** Crea o cambia: el móvil pone el identificador, y repetir un envío cortado no duplica nada. */
  @Put('products/:id')
  @HttpCode(204)
  @Throttle(PRODUCT_THROTTLE)
  updateProduct(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductInputSchema) body: ProductInput,
  ): Promise<void> {
    return this.saveProduct(me.accountId, id, body);
  }

  /** Guarda y pasa el texto por la revisión automática, que solo abre caso (TRV-07). */
  private async saveProduct(accountId: string, id: string, body: ProductInput): Promise<void> {
    await this.tienda.seller.saveProduct(accountId, id, body);
    const options = body.variants.map((option) => option.name).join(' ');
    const target: ReportedTarget = {
      origin: 'tienda',
      target: 'producto',
      targetId: id,
      accountId,
    };
    await this.reports.screen(target, `${body.name}\n${body.description}\n${options}`);
    await this.reports.screenMedia(target);
  }

  @Put('products/:id/active')
  @HttpCode(204)
  @Throttle(PRODUCT_THROTTLE)
  setActive(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductActiveSchema) body: ProductActive,
  ): Promise<void> {
    return this.tienda.seller.setActive(me.accountId, id, body.active);
  }

  @Post('orders/:id/shipment')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(204)
  @Throttle(ORDER_THROTTLE)
  ship(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ShipmentSchema) body: Shipment,
  ): Promise<void> {
    return this.tienda.seller.ship(me.accountId, id, body.tracking);
  }

  @Post('orders/:id/rejection')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(204)
  @Throttle(ORDER_THROTTLE)
  reject(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.tienda.seller.reject(me.accountId, id);
  }

  /** Confirma una devolución recibida, o acepta que un pedido no llegó: se devuelve el dinero. */
  @Post('orders/:id/return')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(204)
  @Throttle(ORDER_THROTTLE)
  refund(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.tienda.seller.refund(me.accountId, id);
  }

  /** No está de acuerdo con quien compró: lo decide el equipo de LUMEN. */
  @Post('orders/:id/dispute')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(204)
  @Throttle(ORDER_THROTTLE)
  dispute(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(OrderDisputeSchema) body: OrderDispute,
  ): Promise<void> {
    return this.tienda.seller.dispute(me.accountId, id, body.text);
  }
}
