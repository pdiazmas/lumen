import {
  LumenError,
  SupportWriteSchema,
  type StaffSupportCase,
  type StaffSupportThread,
  type SupportWrite,
} from '@lumen/contracts';
import type { StaffPrincipal } from '@lumen/staff';
import type { Support } from '@lumen/support';
import type { Wallet } from '@lumen/wallet';
import { Get, HttpCode, Inject, Optional, Post } from '@nestjs/common';
import { WALLET } from '../banco/tokens';
import { IdParam } from '../http/routes';
import { SUPPORT } from '../moderation/tokens';
import { ZodBody } from '../security/validation';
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

  @Post('cases/:id/resolve')
  @HttpCode(204)
  async resolve(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    await this.audited(me, id, 'Caso resuelto');
    await this.support.cases.resolve(id);
  }
}
