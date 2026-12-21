import {
  SupportWriteSchema,
  type StaffSupportCase,
  type StaffSupportThread,
  type SupportWrite,
} from '@lumen/contracts';
import type { StaffPrincipal } from '@lumen/staff';
import type { Support } from '@lumen/support';
import { Get, HttpCode, Inject, Post } from '@nestjs/common';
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
    await this.support.cases.reply(me.member, id, body.text);
  }

  @Post('cases/:id/resolve')
  @HttpCode(204)
  async resolve(@IdParam('id') id: string): Promise<void> {
    await this.support.cases.resolve(id);
  }
}
