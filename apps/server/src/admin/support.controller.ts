import type { Citas } from '@lumen/citas';
import type { Comida } from '@lumen/comida';
import {
  CaseNumberSchema,
  ClaimAnswerSchema,
  StaffClaimAnswerSchema,
  LumenError,
  StaffSupportReplySchema,
  StaffSupportSeenSchema,
  type CaseNumber,
  type ClaimAnswer,
  type StaffClaimAnswer,
  type StaffOrderClaim,
  type StaffShopDispute,
  type StaffSupportCase,
  type StaffSupportQueue,
  type StaffSupportReply,
  type StaffSupportSeen,
  type StaffSupportThread,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { StaffPrincipal } from '@lumen/staff';
import type { QueuedCase, Support } from '@lumen/support';
import type { Tienda } from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import { Delete, Get, HttpCode, Inject, Logger, Optional, Post } from '@nestjs/common';
import { WALLET } from '../banco/tokens';
import { CITAS } from '../citas/tokens';
import { COMIDA } from '../comida/tokens';
import { IdParam } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { SUPPORT } from '../moderation/tokens';
import { NeedsPillar } from '../security/decorators';
import { safeError } from '../security/logging';
import { ZodBody, ZodQuery } from '../security/validation';
import { TIENDA } from '../tienda/tokens';
import { AdminAccess } from './access';
import { AdminRoutes, CurrentStaff } from './staff.guard';

/** Las cuentas de unos casos, sin repetir ni contar a quien escribió sin entrar en la suya. */
const accountsOf = (cases: { accountId: string | null }[]) => [
  ...new Set(cases.flatMap(({ accountId }) => accountId ?? [])),
];

/** A quién le afecta una incidencia: quien pidió y quien lleva el restaurante, si no es de prueba. */
const partiesOf = (claim: { customerId: string; venueOwnerId: string | null }) =>
  [claim.customerId, claim.venueOwnerId].filter((id) => id !== null);

/**
 * Cola de soporte (d-adm-soporte). Abrir un caso da acceso temporal a esa persona y queda en el
 * registro. El panel no puede ver ni cambiar credenciales de nadie.
 */
@AdminRoutes('support', 'support')
export class AdminSupportController {
  private readonly logger = new Logger('Soporte');

  constructor(
    @Inject(SUPPORT) private readonly support: Support,
    @Inject(IDENTITY) private readonly identity: Identity,
    private readonly access: AdminAccess,
    @Optional() @Inject(WALLET) private readonly wallet?: Wallet,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
    @Optional() @Inject(CITAS) private readonly citas?: Citas,
    @Optional() @Inject(TIENDA) private readonly tienda?: Tienda,
  ) {}

  @Get('cases')
  async queue(@CurrentStaff() me: StaffPrincipal): Promise<StaffSupportQueue> {
    const { cases, total } = await this.support.cases.queue();
    const theirs = await this.notOwn(me, cases);
    await this.listed(me, 'Cola de soporte', theirs);
    return { cases: await this.named(theirs), total: total - cases.length + theirs.length };
  }

  /** Los últimos resueltos, por si hay que reabrir uno cerrado por error. */
  @Get('cases/resolved')
  async resolved(@CurrentStaff() me: StaffPrincipal): Promise<StaffSupportCase[]> {
    const cases = await this.notOwn(me, await this.support.cases.resolved());
    await this.listed(me, 'Casos de soporte resueltos', cases);
    return this.named(cases);
  }

  /** Sin los suyos, que no podría abrir (PER-14). */
  private async notOwn<T extends { accountId: string | null }>(me: StaffPrincipal, items: T[]) {
    const own = await this.access.ownership(me);
    return items.filter(({ accountId }) => !accountId || !own(accountId));
  }

  /** La cola dice cómo se llama cada persona: queda quién las ha visto (REP9-10). */
  private async listed(me: StaffPrincipal, action: string, cases: { accountId: string | null }[]) {
    const seen = accountsOf(cases);
    if (seen.length) await this.access.record(me, action, null, seen);
  }

  /** A qué caso lleva el número que da quien escribe. */
  @Get('cases/numbered')
  async numbered(@ZodQuery(CaseNumberSchema) q: CaseNumber): Promise<{ id: string }> {
    return { id: await this.support.cases.byRef(q.n) };
  }

  @Get('cases/:id')
  async detail(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<StaffSupportThread> {
    const thread = await this.support.cases.detail(id);
    await this.audited(me, thread.case, 'Caso de soporte');
    const [named] = await this.named([thread.case]);
    const { accountId } = thread.case;
    const plus = accountId ? await this.identity.plus.forStaff(accountId) : null;
    return { ...thread, case: named!, plus, ...(await this.datingOf(accountId)) };
  }

  /** Lo de Citas, si se puede leer: con el pilar caído los casos se siguen atendiendo (D-93). */
  private async datingOf(
    accountId: string | null,
  ): Promise<Pick<StaffSupportThread, 'dating' | 'datingFailed'>> {
    try {
      const dating = (accountId && (await this.citas?.profiles.forStaff(accountId))) || null;
      return { dating, datingFailed: false };
    } catch (error) {
      this.logger.error({ error: safeError(error) }, 'No se puede leer Citas');
      return { dating: null, datingFailed: true };
    }
  }

  @Post('cases/:id/messages')
  @HttpCode(204)
  async reply(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(StaffSupportReplySchema) body: StaffSupportReply,
  ): Promise<void> {
    const item = await this.unresolved(id);
    await this.audited(me, item, 'Respuesta de soporte');
    await this.support.cases.reply(me.member, id, body.text, new Date(body.seenAt));
    await this.tellIfCutOff(item);
  }

  @Post('cases/:id/resolve')
  @HttpCode(204)
  async resolve(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(StaffSupportSeenSchema) body: StaffSupportSeen,
  ): Promise<void> {
    const item = await this.unresolved(id);
    await this.audited(me, item, 'Caso resuelto');
    await this.support.cases.resolve(id, new Date(body.seenAt));
    // Ya contestado, se le avisó al escribirle.
    if (item.status === 'abierto') await this.tellIfCutOff(item);
  }

  @Post('cases/:id/reopen')
  @HttpCode(204)
  async reopen(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    const { accountId, ref: caseRef } = await this.support.cases.summary(id);
    if (accountId) await this.access.assertNotOwn(me, [accountId], caseRef);
    await this.access.record(me, 'Caso de soporte reabierto', { accountId, caseRef });
    await this.support.cases.reopen(id);
  }

  /** Lo pide quien escribió sin entrar en su cuenta, desde ese correo: no tiene dónde borrarlo. */
  @Delete('cases/:id')
  @HttpCode(204)
  async remove(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    const { accountId, ref: caseRef } = await this.support.cases.summary(id);
    if (accountId) throw new LumenError('FORBIDDEN');
    await this.access.record(me, 'Caso de soporte borrado', { accountId, caseRef });
    await this.support.cases.remove(id);
  }

  /**
   * Levanta en Citas la retirada que venía de otra cuenta con su mismo contacto. No toca una decidida
   * sobre esta cuenta: esa se reclama y la mira moderación.
   */
  @Post('cases/:id/dating-removal/lift')
  @NeedsPillar('citas')
  @HttpCode(204)
  async liftRemoval(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    const item = await this.unresolved(id);
    if (!this.citas || !item.accountId) throw new LumenError('NOT_FOUND');
    await this.audited(me, item, 'Retirada heredada de Citas levantada');
    await this.citas.removals.liftInherited(item.accountId);
  }

  /**
   * Antes de llamar por teléfono a alguien por un caso, se anuncia: su app confirma durante unos
   * minutos que la llamada es de LUMEN (BAN-31). Sin Banco no hay dónde enseñarlo.
   */
  @Post('cases/:id/call')
  @NeedsPillar('banco')
  @HttpCode(204)
  async announceCall(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    if (!this.wallet) throw new LumenError('NOT_FOUND');
    const item = await this.unresolved(id);
    if (!item.accountId) throw new LumenError('FORBIDDEN');
    // Sin verificar, congelada o cerrada no entra en Banco, y la app no se lo podría confirmar (JOR-06).
    const { verification } = await this.identity.staff.account(item.accountId);
    if (verification !== 'approved' || (await this.identity.staff.isCutOff(item.accountId)))
      throw new LumenError('FORBIDDEN');
    // El aviso sale en la portada de Banco: sin cuenta abierta no lo vería en ningún sitio (R9A-02).
    if (!(await this.wallet.accounts.find(item.accountId))) throw new LumenError('FORBIDDEN');
    await this.audited(me, item, 'Llamada anunciada');
    await this.wallet.fraud.announceCall(item.accountId);
  }

  /** Sin centro de avisos solo se entera por correo o SMS. */
  private async tellIfCutOff({ accountId }: QueuedCase): Promise<void> {
    if (!accountId) return;
    const cutOff = await this.identity.staff.isCutOff(accountId).catch(() => false);
    if (cutOff) await this.identity.staff.tell(accountId, 'support_answered');
  }

  private async unresolved(id: string): Promise<QueuedCase> {
    const item = await this.support.cases.summary(id);
    if (item.status === 'resuelto') throw new LumenError('CONFLICT');
    return item;
  }

  /** Escribir en un caso o cerrarlo pide el mismo acceso que leerlo, y deja rastro (EST-71). */
  private async audited(me: StaffPrincipal, item: QueuedCase, action: string): Promise<void> {
    const { accountId, ref, status } = item;
    // Sin saber de quién es no hay cuenta que abrir: este caso no da acceso a ninguna.
    if (!accountId) return this.access.record(me, action, { accountId, caseRef: ref });
    await this.access.assertNotOwn(me, [accountId], ref);
    const grant = await this.access.forCase(me, accountId, ref, status !== 'resuelto');
    await this.access.record(me, action, grant);
  }

  private async named(cases: QueuedCase[]): Promise<StaffSupportCase[]> {
    const names = await this.identity.staff.usernames(accountsOf(cases));
    return cases.map((c) => ({ ...c, username: (c.accountId && names.get(c.accountId)) || null }));
  }

  /** Incidencias de pedidos que el restaurante no ha aceptado o no ha contestado (SEG-28). */
  @Get('order-claims')
  orderClaims(@CurrentStaff() me: StaffPrincipal): Promise<StaffOrderClaim[]> {
    return this.claims(me, 'soporte');
  }

  /** Las denegadas hace poco que aún se pueden corregir: el restaurante no las ha cobrado. */
  @Get('order-claims/denied')
  deniedClaims(@CurrentStaff() me: StaffPrincipal): Promise<StaffOrderClaim[]> {
    return this.claims(me, 'denegada');
  }

  private async claims(
    me: StaffPrincipal,
    status: 'soporte' | 'denegada',
  ): Promise<StaffOrderClaim[]> {
    if (!this.comida) return [];
    const own = await this.access.ownership(me);
    // Ni las que pone uno ni las de su propio restaurante (PER-14).
    const claims = (await this.comida.claims.list(status)).filter(
      (claim) => !partiesOf(claim).some(own),
    );
    if (!claims.length) return [];
    const asking = [...new Set(claims.map(({ customerId }) => customerId))];
    const venues = [...new Set(claims.map(({ restaurantId }) => restaurantId))];
    const [names, ofCustomer, ofVenue] = await Promise.all([
      this.identity.staff.usernames(asking),
      this.comida.claims.history('ownerId', asking),
      this.comida.claims.history('restaurantId', venues),
    ]);
    await this.access.record(me, 'Incidencias de pedidos', null, asking);
    return claims.map(({ customerId, restaurantId, venueOwnerId: _owner, ...claim }) => ({
      ...claim,
      username: names.get(customerId) ?? null,
      customerHistory: ofCustomer(customerId),
      venueHistory: ofVenue(restaurantId),
    }));
  }

  /** Una denegada por error vuelve a la cola, y quien reclamó la ve otra vez en revisión. */
  @Post('order-claims/:id/reopen')
  @HttpCode(204)
  async reopenOrderClaim(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<void> {
    const { comida, claim } = await this.claim(me, 'denegada', id);
    const about = { accountId: claim.customerId, caseRef: null };
    await this.access.record(me, 'Incidencia de pedido reabierta', about);
    await comida.claims.reopen(id);
  }

  /** Una incidencia en ese estado que no es suya. */
  private async claim(me: StaffPrincipal, status: 'soporte' | 'denegada', id: string) {
    const [claim] = (await this.comida?.claims.list(status, { orderId: id })) ?? [];
    if (!this.comida || !claim) throw new LumenError('NOT_FOUND');
    await this.access.assertNotOwn(me, partiesOf(claim));
    return { comida: this.comida, claim };
  }

  /** Soporte decide: devolver lo reclamado o denegar. Queda en el registro. */
  @Post('order-claims/:id')
  @HttpCode(204)
  async decideOrderClaim(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(StaffClaimAnswerSchema) body: StaffClaimAnswer,
  ): Promise<void> {
    const { comida, claim } = await this.claim(me, 'soporte', id);
    const action = body.refund ? 'Incidencia de pedido devuelta' : 'Incidencia de pedido denegada';
    await this.access.record(me, action, { accountId: claim.customerId, caseRef: null });
    const answer = body.refund ? undefined : body.answer;
    await comida.claims.answer('soporte', id, body.refund, { answer });
  }

  /** Pedidos de la Tienda en los que comprador y tienda no se ponen de acuerdo (TIE-06). */
  @Get('shop-disputes')
  async shopDisputes(@CurrentStaff() me: StaffPrincipal): Promise<StaffShopDispute[]> {
    if (!this.tienda) return [];
    const own = await this.access.ownership(me);
    // Ni los de lo que ha comprado uno ni los de su propia tienda (PER-14).
    const disputes = (await this.tienda.orders.disputes()).filter(
      ({ buyerId, sellerId }) => !own(buyerId) && !own(sellerId),
    );
    if (!disputes.length) return [];
    const asking = [...new Set(disputes.map(({ buyerId }) => buyerId))];
    await this.access.record(me, 'Desacuerdos de la Tienda', null, asking);
    return disputes.map(({ buyerId: _buyer, sellerId: _seller, ...dispute }) => dispute);
  }

  /** Soporte decide: devolver todo el dinero o dar la razón a la tienda. Queda en el registro. */
  @Post('shop-disputes/:id')
  @HttpCode(204)
  async decideShopDispute(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(ClaimAnswerSchema) body: ClaimAnswer,
  ): Promise<void> {
    const [dispute] = (await this.tienda?.orders.disputes(id)) ?? [];
    if (!this.tienda || !dispute) throw new LumenError('NOT_FOUND');
    await this.access.assertNotOwn(me, [dispute.buyerId, dispute.sellerId]);
    const action = body.refund
      ? 'Desacuerdo de la Tienda devuelto'
      : 'Desacuerdo a favor de la tienda';
    await this.access.record(me, action, { accountId: dispute.buyerId, caseRef: null });
    await this.tienda.orders.decide(id, body.refund);
  }
}
