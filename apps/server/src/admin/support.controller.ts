import type { Comida } from '@lumen/comida';
import {
  ClaimAnswerSchema,
  LumenError,
  SupportWriteSchema,
  type ClaimAnswer,
  type StaffOrderClaim,
  type StaffShopDispute,
  type StaffSupportCase,
  type StaffSupportThread,
  type SupportWrite,
} from '@lumen/contracts';
import type { StaffPrincipal } from '@lumen/staff';
import type { Support } from '@lumen/support';
import type { Tienda } from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import { Get, HttpCode, Inject, Optional, Post } from '@nestjs/common';
import { WALLET } from '../banco/tokens';
import { COMIDA } from '../comida/tokens';
import { IdParam } from '../http/routes';
import { SUPPORT } from '../moderation/tokens';
import { ZodBody } from '../security/validation';
import { TIENDA } from '../tienda/tokens';
import { AdminAccess } from './access';
import { AdminRoutes, CurrentStaff } from './staff.guard';

/**
 * Cola de soporte (d-adm-soporte). Abrir un caso da acceso temporal a esa persona y queda en el
 * registro. El panel no puede ver ni cambiar credenciales de nadie.
 */
@AdminRoutes('support', 'support')
export class AdminSupportController {
  constructor(
    @Inject(SUPPORT) private readonly support: Support,
    private readonly access: AdminAccess,
    @Optional() @Inject(WALLET) private readonly wallet?: Wallet,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
    @Optional() @Inject(TIENDA) private readonly tienda?: Tienda,
  ) {}

  @Get('cases')
  queue(): Promise<StaffSupportCase[]> {
    return this.support.cases.queue();
  }

  @Get('cases/:id')
  async detail(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<StaffSupportThread> {
    const thread = await this.support.cases.detail(id);
    const { accountId, ref, status } = thread.case;
    const grant = await this.access.forCase(me, accountId, ref, status !== 'resuelto');
    await this.access.record(me, 'Caso de soporte', grant);
    return thread;
  }

  @Post('cases/:id/messages')
  @HttpCode(204)
  async reply(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(SupportWriteSchema) body: SupportWrite,
  ): Promise<void> {
    await this.audited(me, id, 'Respuesta de soporte');
    await this.support.cases.reply(me.member, id, body.text);
  }

  /** Escribir en un caso o cerrarlo pide el mismo acceso que leerlo, y deja rastro (EST-71). */
  private async audited(me: StaffPrincipal, id: string, action: string): Promise<void> {
    const { accountId, ref, status } = (await this.support.cases.detail(id)).case;
    const grant = await this.access.forCase(me, accountId, ref, status !== 'resuelto');
    await this.access.record(me, action, grant);
  }

  /**
   * Antes de llamar por teléfono a alguien por un caso, se anuncia: su app confirma durante unos
   * minutos que la llamada es de LUMEN (BAN-31). Sin Banco no hay dónde enseñarlo.
   */
  @Post('cases/:id/call')
  @HttpCode(204)
  async announceCall(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    if (!this.wallet) throw new LumenError('NOT_FOUND');
    const { accountId, ref, status } = (await this.support.cases.detail(id)).case;
    const grant = await this.access.forCase(me, accountId, ref, status !== 'resuelto');
    await this.wallet.fraud.announceCall(accountId);
    await this.access.record(me, 'Llamada anunciada', grant);
  }

  /** Incidencias «no llegó» que el restaurante no ha aceptado o no ha contestado (SEG-28). */
  @Get('order-claims')
  async orderClaims(): Promise<StaffOrderClaim[]> {
    if (!this.comida) return [];
    const claims = await this.comida.orders.claims('soporte');
    return claims.map(({ customerId: _customer, ...claim }) => claim);
  }

  /** Soporte decide: devolver el pedido entero o denegar. Queda en el registro. */
  @Post('order-claims/:id')
  @HttpCode(204)
  async decideOrderClaim(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(ClaimAnswerSchema) body: ClaimAnswer,
  ): Promise<void> {
    if (!this.comida) throw new LumenError('NOT_FOUND');
    const claim = (await this.comida.orders.claims('soporte')).find((c) => c.orderId === id);
    if (!claim) throw new LumenError('NOT_FOUND');
    await this.comida.orders.answerClaim('soporte', id, body.refund);
    const action = body.refund ? 'Incidencia de pedido devuelta' : 'Incidencia de pedido denegada';
    await this.access.record(me, action, null, claim.customerId);
  }

  /** Pedidos de la Tienda en los que comprador y tienda no se ponen de acuerdo (TIE-06). */
  @Get('shop-disputes')
  async shopDisputes(): Promise<StaffShopDispute[]> {
    return (await this.tienda?.orders.disputes()) ?? [];
  }

  /** Soporte decide: devolver todo el dinero o dar la razón a la tienda. Queda en el registro. */
  @Post('shop-disputes/:id')
  @HttpCode(204)
  async decideShopDispute(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(ClaimAnswerSchema) body: ClaimAnswer,
  ): Promise<void> {
    if (!this.tienda) throw new LumenError('NOT_FOUND');
    const { buyerId } = await this.tienda.orders.decide(id, body.refund);
    const action = body.refund
      ? 'Desacuerdo de la Tienda devuelto'
      : 'Desacuerdo a favor de la tienda';
    await this.access.record(me, action, null, buyerId);
  }

  @Post('cases/:id/resolve')
  @HttpCode(204)
  async resolve(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    await this.audited(me, id, 'Caso resuelto');
    await this.support.cases.resolve(id);
  }
}
