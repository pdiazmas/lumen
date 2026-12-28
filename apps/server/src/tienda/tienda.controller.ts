import {
  CartQuerySchema,
  OrderPageQuerySchema,
  ProductQuerySchema,
  ProductReportSchema,
  ProductReviewInputSchema,
  ProductReviewQuerySchema,
  PurchaseCreateSchema,
  ReturnRequestSchema,
  ShipmentSchema,
  type CartItems,
  type CartQuery,
  type OrderPageQuery,
  type Product,
  type ProductList,
  type ProductPhoto,
  type ProductQuery,
  type ProductReport,
  type ProductReviewInput,
  type ProductReviewQuery,
  type ProductReviews,
  type PurchaseCreate,
  type ReturnRequest,
  type SellerIdentity,
  type Shipment,
  type Shop,
  type ShopOrder,
  type ShopOrderPage,
  type ShopOrders,
  type PlacedPurchase,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import type { ReportedKind, Tienda } from '@lumen/tienda';
import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Logger,
  Optional,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { LaterFields } from '../http/later-fields';
import { MEDIA_CACHE, sendMedia } from '../http/media';
import {
  CurrentPrincipal,
  IdParam,
  NeedsPillar,
  PillarRoute,
  ZodBody,
  ZodQuery,
  perHour,
  type Principal,
} from '../http/pillar';
import { AllowClosed, WhilePaused } from '../security/decorators';
import { FileUpload } from '../security/throttling';
import { ReportForwarder, reportFrom } from '../moderation/forwarder';
import { SOCIAL } from '../social/tokens';
import { LATER_ORDER_FIELDS } from './later-order-fields';
import { TIENDA } from './tokens';

/** De sobra para una persona, corto para quien rastrea el catálogo. */
const BROWSE_THROTTLE = perHour(1500);
const MEDIA_THROTTLE = perHour(5000);
/** Comprar mueve dinero: un límite bajo frena pruebas automáticas y errores en bucle. */
const PURCHASE_THROTTLE = perHour(30);
const ORDER_THROTTLE = perHour(30);
const REVIEW_THROTTLE = perHour(20);
const REPORT_THROTTLE = perHour(20);

/** La Tienda vista por quien compra: catálogo, opiniones, carrito y pedidos (TIE-01 a TIE-06). */
@Controller('v1/tienda')
@PillarRoute('tienda')
export class TiendaController {
  private readonly log = new Logger(TiendaController.name);

  constructor(
    @Inject(TIENDA) private readonly tienda: Tienda,
    private readonly reports: ReportForwarder,
    @Optional() @Inject(SOCIAL) private readonly social?: Social,
  ) {}

  @LaterFields('shippingCents', 'taste', 'paused')
  @Get('products')
  @Throttle(BROWSE_THROTTLE)
  products(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(ProductQuerySchema) query: ProductQuery,
  ): Promise<ProductList> {
    return this.tienda.catalog.list(me.accountId, query);
  }

  @LaterFields('problemPercent', 'paused')
  @Get('products/:id')
  @Throttle(BROWSE_THROTTLE)
  product(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Product> {
    return this.tienda.catalog.get(me.accountId, id);
  }

  @Put('products/:id/favorite')
  @HttpCode(204)
  save(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.tienda.catalog.setSaved(me.accountId, id, true);
  }

  @Delete('products/:id/favorite')
  @HttpCode(204)
  unsave(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.tienda.catalog.setSaved(me.accountId, id, false);
  }

  @LaterFields('returned', 'counts', 'nextPage')
  @Get('products/:id/reviews')
  reviews(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(ProductReviewQuerySchema) query: ProductReviewQuery,
  ): Promise<ProductReviews> {
    return this.tienda.reviews.list(me.accountId, id, query);
  }

  @LaterFields('returned', 'counts', 'nextPage')
  @Put('products/:id/review')
  @Throttle(REVIEW_THROTTLE)
  async review(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductReviewInputSchema) body: ProductReviewInput,
  ): Promise<ProductReviews> {
    const reviewId = await this.tienda.reviews.save(me.accountId, id, body);
    await this.reports.screen(
      { origin: 'tienda', target: 'resena', targetId: reviewId, accountId: me.accountId },
      body.text,
    );
    return this.tienda.reviews.list(me.accountId, id);
  }

  @LaterFields('returned', 'counts', 'nextPage')
  @Delete('products/:id/review')
  @Throttle(REVIEW_THROTTLE)
  async removeReview(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<ProductReviews> {
    await this.tienda.reviews.remove(me.accountId, id);
    return this.tienda.reviews.list(me.accountId, id);
  }

  /** Denuncia de un producto: va a la cola común de moderación (TRV-22, DSA art. 16). */
  @Post('products/:id/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  report(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductReportSchema) body: ProductReport,
  ): Promise<void> {
    return this.file(me.accountId, 'producto', id, body);
  }

  @Post('reviews/:id/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  reportReview(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductReportSchema) body: ProductReport,
  ): Promise<void> {
    return this.file(me.accountId, 'resena', id, body);
  }

  @Post('shops/:id/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  reportShop(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ProductReportSchema) body: ProductReport,
  ): Promise<void> {
    return this.file(me.accountId, 'tienda', id, body);
  }

  private async file(
    reporterId: string,
    kind: ReportedKind,
    targetId: string,
    body: ProductReport,
  ): Promise<void> {
    const report = await this.tienda.moderation.report(reporterId, kind, targetId, body);
    const target = {
      origin: 'tienda',
      target: kind,
      targetId,
      accountId: report.accountId,
    } as const;
    await this.reports.report(
      reportFrom(reporterId, target, body.reason, report.id, body.text || null),
    );
  }

  @LaterFields('problemPercent', 'paused', 'rating', 'sold')
  @Get('shops/:id')
  shop(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Shop> {
    return this.tienda.catalog.shop(me.accountId, id);
  }

  /** Quién vende: se enseña antes de pagar (NUC-06). */
  @Get('shops/:id/business')
  business(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<SellerIdentity> {
    return this.tienda.catalog.seller(me.accountId, id);
  }

  @Get('media/:id')
  @Throttle(MEDIA_THROTTLE)
  @Header('Cache-Control', MEDIA_CACHE)
  async media(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @Res({ passthrough: true }) res: Response,
    /** `pequena` pide la versión para listas; cualquier otra cosa, la entera. */
    @Query('v') version?: string,
  ) {
    return sendMedia(await this.tienda.photos.open(me.accountId, id, version === 'pequena'), res);
  }

  /** El carrito vive en el móvil: esto le dice qué cuesta y qué queda ahora. */
  @LaterFields('problemPercent', 'paused')
  @Post('cart')
  @HttpCode(200)
  @Throttle(BROWSE_THROTTLE)
  async cart(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CartQuerySchema) body: CartQuery,
  ): Promise<CartItems> {
    return { items: await this.tienda.catalog.cart(me.accountId, body.variantIds) };
  }

  @LaterFields(...LATER_ORDER_FIELDS, 'returnText')
  @Post('purchases')
  @NeedsPillar('banco')
  @Throttle(PURCHASE_THROTTLE)
  async purchase(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PurchaseCreateSchema) body: PurchaseCreate,
  ): Promise<ShopOrders> {
    const orders = await this.tienda.orders.purchase(me.accountId, body, (productIds) =>
      this.adsOf(me.accountId, productIds),
    );
    return { orders };
  }

  /** Si Social no contesta se pierde la comisión del anuncio, no la venta (R2A-12). */
  private async adsOf(accountId: string, productIds: string[]): Promise<Map<string, string>> {
    if (!this.social) return new Map();
    try {
      return await this.social.ads.openedFor(accountId, productIds);
    } catch (error) {
      this.log.error(`No se sabe de qué anuncio viene una compra: ${error}`);
      return new Map();
    }
  }

  /** Lo que se hizo con la clave de una compra que se quedó sin respuesta (R9B-01). */
  @Get('purchases/:key')
  @WhilePaused()
  @AllowClosed()
  async placed(
    @CurrentPrincipal() me: Principal,
    @IdParam('key') key: string,
  ): Promise<PlacedPurchase> {
    return { orderIds: await this.tienda.orders.placedWith(me.accountId, key) };
  }

  @LaterFields(...LATER_ORDER_FIELDS, 'returnText', 'nextPage')
  @Get('orders')
  @WhilePaused()
  @AllowClosed()
  orders(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(OrderPageQuerySchema) { page }: OrderPageQuery,
  ): Promise<ShopOrderPage> {
    return this.tienda.orders.list(me.accountId, page);
  }

  @LaterFields(...LATER_ORDER_FIELDS, 'returnText')
  @Get('orders/:id')
  @WhilePaused()
  @AllowClosed()
  order(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<ShopOrder> {
    return this.tienda.orders.get(me.accountId, id);
  }

  @LaterFields(...LATER_ORDER_FIELDS, 'returnText')
  @Post('orders/:id/cancellation')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  cancel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<ShopOrder> {
    return this.tienda.orders.cancel(me.accountId, id);
  }

  @LaterFields(...LATER_ORDER_FIELDS, 'returnText')
  @Post('orders/:id/reception')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  receive(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<ShopOrder> {
    return this.tienda.orders.receive(me.accountId, id);
  }

  @LaterFields(...LATER_ORDER_FIELDS, 'returnText')
  @Post('orders/:id/return')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  askReturn(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReturnRequestSchema) body: ReturnRequest,
  ): Promise<ShopOrder> {
    return this.tienda.orders.askReturn(me.accountId, id, body);
  }

  /** Una foto para una reclamación o una devolución: el servidor la limpia (SEC-31). */
  @Put('media/photo')
  @WhilePaused()
  @AllowClosed()
  @FileUpload()
  uploadPhoto(@CurrentPrincipal() me: Principal, @Req() req: Request): Promise<ProductPhoto> {
    return this.tienda.photos.upload(me.accountId, req);
  }

  /** «No me ha llegado»: para el cobro de la tienda hasta que se aclare. */
  @Post('orders/:id/claim')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  claim(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReturnRequestSchema) body: ReturnRequest,
  ): Promise<ShopOrder> {
    return this.tienda.orders.claim(me.accountId, id, body);
  }

  /** Ya lo ha mandado de vuelta. */
  @Post('orders/:id/return/shipment')
  @WhilePaused()
  @AllowClosed()
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  sendReturn(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ShipmentSchema) body: Shipment,
  ): Promise<ShopOrder> {
    return this.tienda.orders.sendReturn(me.accountId, id, body.tracking);
  }

  /** Al final se lo queda. */
  @Delete('orders/:id/return')
  @WhilePaused()
  @AllowClosed()
  @Throttle(ORDER_THROTTLE)
  keep(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<ShopOrder> {
    return this.tienda.orders.keep(me.accountId, id);
  }
}
