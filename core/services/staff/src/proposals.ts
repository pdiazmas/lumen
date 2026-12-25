import {
  LumenError,
  type DecisionRequest,
  type ProposalAnswer,
  type StaffProposal,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq } from 'drizzle-orm';
import { toMember } from './audit';
import { assertIndependent, type StaffContext } from './context';
import { members, proposals } from './schema';
import type { StaffPrincipal } from './sessions';

type ProposalKind = (typeof proposals.$inferSelect)['kind'];

interface Proposal {
  kind: ProposalKind;
  /** El caso o la verificación. */
  targetId: string;
  accountId: string;
  /** La decisión de un cierre. */
  decision?: DecisionRequest;
}

/**
 * Decisiones que no toma una persona sola (SEG-56): cerrar una cuenta y aprobar una verificación
 * con dudas. Quien decide propone y otra persona de la misma cola la aprueba o la rechaza.
 */
export class ProposalService {
  constructor(private readonly ctx: StaffContext) {}

  /** Con una sola persona en cada cola no habría quien aprobara: va con el doble control. */
  get required(): boolean {
    return !!this.ctx.dualControl;
  }

  /** Las que esperan respuesta, por el caso o la verificación de que tratan. */
  async pending(kind: ProposalKind): Promise<Map<string, StaffProposal>> {
    const rows = await this.ctx.db
      .select()
      .from(proposals)
      .innerJoin(members, eq(members.id, proposals.memberId))
      .where(this.waiting(kind))
      .orderBy(proposals.createdAt);
    return new Map(
      rows.map(({ proposals: row, members: member }) => [
        row.targetId,
        {
          id: row.id,
          by: toMember(member),
          decision: row.decision,
          createdAt: row.createdAt.toISOString(),
        },
      ]),
    );
  }

  /** Mientras espera respuesta no se decide lo mismo por otro lado. */
  async assertNone(kind: ProposalKind, targetId: string): Promise<void> {
    if ((await this.pending(kind)).has(targetId)) throw new LumenError('CONFLICT');
  }

  /**
   * Deja la propuesta apuntada y hace lo que la acompaña. En este orden: sin propuesta a la vista,
   * nadie sabría por qué un caso no se deja decidir.
   */
  async propose(
    who: StaffPrincipal,
    { kind, targetId, ...about }: Proposal,
    apply: () => Promise<void> = async () => undefined,
  ): Promise<void> {
    const added = await this.ctx.db
      .insert(proposals)
      .values({
        id: uuidv7(),
        kind,
        targetId,
        ...about,
        memberId: who.member.id,
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing()
      .returning({ id: proposals.id });
    if (added.length === 0) throw new LumenError('CONFLICT');
    try {
      await apply();
    } catch (error) {
      await this.withdraw(kind, targetId);
      throw error;
    }
  }

  /** Quita la que esté pendiente: lo que proponía ya no viene al caso. */
  async withdraw(kind: ProposalKind, targetId: string): Promise<void> {
    await this.ctx.db.delete(proposals).where(this.waiting(kind, targetId));
  }

  /**
   * La aprueba otra persona independiente; rechazarla puede cualquiera, también quien la hizo.
   * `apply` hace lo que toque dentro de la reserva: si falla, la propuesta sigue pendiente.
   */
  async answer(
    who: StaffPrincipal,
    kind: ProposalKind,
    targetId: string,
    { id, approve }: ProposalAnswer,
    apply: (proposal: StaffProposal) => Promise<void>,
  ): Promise<void> {
    const proposal = (await this.pending(kind)).get(targetId);
    if (proposal?.id !== id) throw new LumenError('CONFLICT');
    if (approve) {
      if (proposal.by.id === who.member.id) throw new LumenError('FORBIDDEN');
      await assertIndependent(this.ctx, who.member.id, proposal.by.id);
    }
    await this.ctx.db.transaction(async (tx) => {
      const answered = await tx
        .update(proposals)
        .set({ status: approve ? 'aprobada' : 'rechazada', answeredBy: who.member.id })
        .where(and(eq(proposals.id, id), eq(proposals.status, 'pendiente')))
        .returning({ id: proposals.id });
      if (answered.length === 0) throw new LumenError('CONFLICT');
      await apply(proposal);
    });
  }

  private waiting(kind: ProposalKind, targetId?: string) {
    return and(
      eq(proposals.kind, kind),
      eq(proposals.status, 'pendiente'),
      targetId ? eq(proposals.targetId, targetId) : undefined,
    );
  }

  async purgeAccount(accountId: string): Promise<void> {
    await this.ctx.db.delete(proposals).where(eq(proposals.accountId, accountId));
  }
}
