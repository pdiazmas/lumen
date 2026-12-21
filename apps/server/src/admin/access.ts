import type { AccessGrant } from '@lumen/contracts';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Inject, Injectable } from '@nestjs/common';
import { STAFF } from '../moderation/tokens';

/**
 * Accesos del personal a los datos de una persona (SEC-21): cada lectura exige un acceso vigente
 * y queda en el registro con su caso y quién lo aprobó.
 */
@Injectable()
export class AdminAccess {
  constructor(@Inject(STAFF) private readonly staff: Staff) {}

  /**
   * Acceso para trabajar un caso. Si no lo tiene, se concede solo cuando el caso lo justifica
   * (`justified`: abierto o con una reclamación pendiente); si no, FORBIDDEN.
   */
  async forCase(
    who: StaffPrincipal,
    accountId: string,
    caseRef: string,
    justified: boolean,
  ): Promise<AccessGrant> {
    return (
      (await this.staff.grants.active(who.member.id, accountId, 'caso')) ??
      this.staff.grants.request(
        who,
        { accountId, scope: 'caso', caseRef, justification: `Revisión del caso ${caseRef}` },
        justified,
      )
    );
  }

  /** Anota una acción sobre una persona con el acceso que la permite. */
  async record(who: StaffPrincipal, action: string, grant: AccessGrant | null, accountId?: string) {
    await this.staff.audit.record({
      memberId: who.member.id,
      action,
      accountId: accountId ?? grant?.accountId ?? null,
      caseRef: grant?.caseRef ?? null,
      approvedBy: grant ? (grant.approvedBy?.name ?? 'Automático') : null,
    });
  }
}
