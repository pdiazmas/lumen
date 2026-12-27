import {
  ProductActiveSchema,
  ProductInputSchema,
  ShipmentSchema,
  ShopInputSchema,
  type ProductActive,
  type ProductInput,
  type ProductPhoto,
  type SellerPanel,
  type Shipment,
  type Shop,
  type ShopInput,
} from '@lumen/contracts';
import type { Tienda } from '@lumen/tienda';
import { Controller, Get, HttpCode, Inject, Post, Put, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  CurrentPrincipal,
  IdParam,
  PillarRoute,
  ZodBody,
  perHour,
  type Principal,
} from '../http/pillar';
import { ReportForwarder } from '../moderation/forwarder';
import { FileUpload } from '../security/throttling';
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

  @Get()
  panel(@CurrentPrincipal() me: Principal): Promise<SellerPanel> {
    return this.tienda.seller.panel(me.accountId);
  }

  @Put('shop')
  @Throttle(SHOP_THROTTLE)
  saveShop(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ShopInputSchema) body: ShopInput,
  ): Promise<Shop> {
    return this.tienda.seller.saveShop(me.accountId, body);
  }

  /** Foto en bruto: el servidor la limpia y la vuelve a codificar (SEC-31). */
  @Put('media/photo')
  @FileUpload()
  @Throttle(PHOTO_THROTTLE)
  uploadPhoto(@CurrentPrincipal() me: Principal, @Req() req: Request): Promise<ProductPhoto> {
    return this.tienda.photos.upload(me.accountId, req);
  }

  @Post('products')
  @HttpCode(204)
  @Throttle(PRODUCT_THROTTLE)
  addProduct(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ProductInputSchema) body: ProductInput,
  ): Promise<void> {
    return this.saveProduct(me.accountId, body);
  }

  @Put('products/:id')
  @HttpCode(204)
  @Throttle(PRODUCT_THROTTLE)
  updateProduct(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductInputSchema) body: ProductInput,
  ): Promise<void> {
    return this.saveProduct(me.accountId, body, id);
  }

  /** Guarda y pasa el texto por la revisión automática, que solo abre caso (TRV-07). */
  private async saveProduct(accountId: string, body: ProductInput, id?: string): Promise<void> {
    const targetId = await this.tienda.seller.saveProduct(accountId, body, id);
    await this.reports.screen(
      { origin: 'tienda', target: 'producto', targetId, accountId },
      `${body.name}\n${body.description}`,
    );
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
  @HttpCode(204)
  @Throttle(ORDER_THROTTLE)
  reject(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.tienda.seller.reject(me.accountId, id);
  }

  @Post('orders/:id/return')
  @HttpCode(204)
  @Throttle(ORDER_THROTTLE)
  acceptReturn(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.tienda.seller.acceptReturn(me.accountId, id);
  }
}
