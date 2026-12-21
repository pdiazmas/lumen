import type { Comida } from '@lumen/comida';
import {
  AddressInputSchema,
  OrderCreateSchema,
  RestaurantQuerySchema,
  type Address,
  type AddressInput,
  type AddressList,
  type Order,
  type OrderCreate,
  type OrderList,
  type Restaurant,
  type RestaurantList,
  type RestaurantQuery,
} from '@lumen/contracts';
import { Controller, Delete, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { PillarRoute } from '../security/decorators';
import { ZodBody, ZodQuery } from '../security/validation';
import { COMIDA } from './tokens';

/** Pedir mueve dinero: un límite bajo frena pruebas automáticas y errores en bucle. */
const ORDER_THROTTLE = perHour(30);
const ADDRESS_THROTTLE = perHour(60);

/** Restaurantes, carta, direcciones y pedidos (COM-02, 04, 10 a 12, 23, 24, 33, 38). */
@Controller('v1/comida')
@PillarRoute('comida')
export class ComidaController {
  constructor(@Inject(COMIDA) private readonly comida: Comida) {}

  @Get('restaurants')
  async restaurants(
    @ZodQuery(RestaurantQuerySchema) query: RestaurantQuery,
  ): Promise<RestaurantList> {
    return { restaurants: await this.comida.restaurants.list(query) };
  }

  @Get('restaurants/:id')
  restaurant(@IdParam('id') id: string): Promise<Restaurant> {
    return this.comida.restaurants.get(id);
  }

  @Get('addresses')
  async addresses(@CurrentPrincipal() me: Principal): Promise<AddressList> {
    return { addresses: await this.comida.addresses.list(me.accountId) };
  }

  @Post('addresses')
  @Throttle(ADDRESS_THROTTLE)
  addAddress(
    @CurrentPrincipal() me: Principal,
    @ZodBody(AddressInputSchema) body: AddressInput,
  ): Promise<Address> {
    return this.comida.addresses.add(me.accountId, body);
  }

  @Delete('addresses/:id')
  @HttpCode(204)
  removeAddress(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.addresses.remove(me.accountId, id);
  }

  @Get('orders')
  async orders(@CurrentPrincipal() me: Principal): Promise<OrderList> {
    return { orders: await this.comida.orders.list(me.accountId) };
  }

  @Post('orders')
  @Throttle(ORDER_THROTTLE)
  order(
    @CurrentPrincipal() me: Principal,
    @ZodBody(OrderCreateSchema) body: OrderCreate,
  ): Promise<Order> {
    return this.comida.orders.create(me.accountId, body);
  }

  @Get('orders/:id')
  getOrder(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Order> {
    return this.comida.orders.get(me.accountId, id);
  }

  @Post('orders/:id/cancellation')
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  cancel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Order> {
    return this.comida.orders.cancel(me.accountId, id);
  }
}
