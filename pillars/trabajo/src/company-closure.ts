import { workDay } from '@lumen/contracts';
import { and, eq, inArray, isNotNull, isNull, ne, notExists, or } from 'drizzle-orm';
import type { ActivityLog } from './activity';
import { teamKey } from './companies';
import { atomically, takeTurn, type TrabajoContext, type TrabajoDb } from './context';
import { notWorked, unsigned } from './contract-state';
import type { ProfileService } from './profiles';
import { activity, applications, companies, contracts, jobs, members } from './schema';

/** Qué pasa con las empresas de quien borra su cuenta: las hereda alguien o se cierran. */
export class CompanyClosure {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly profiles: ProfileService,
    private readonly records: ActivityLog,
  ) {}

  /** Quien heredaría la empresa: el gestor activo que lleva más tiempo con cuenta. */
  private async heirOf(tx: TrabajoDb, companyId: string): Promise<string | undefined> {
    const managers = await tx
      .select({ id: members.accountId })
      .from(members)
      .where(
        and(
          eq(members.companyId, companyId),
          eq(members.pending, false),
          eq(members.role, 'gestor'),
        ),
      )
      .orderBy(members.accountId);
    const active = await this.ctx.identity.activeAmong(managers.map(({ id }) => id));
    return managers.find(({ id }) => active.has(id))?.id;
  }

  /**
   * Una empresa no se queda sin dueño: la hereda quien ya la gestionaba. Un empleado no: pasaría a
   * ver candidaturas que nadie le confió. Sin heredero, la empresa se cierra: ni ofertas abiertas,
   * ni invitaciones, ni contratos por firmar o por empezar a los que nadie va a atender. Lo que
   * escribió quien se va deja de verse, y las candidaturas acaban sin lo que cada persona mandó.
   */
  private async inherit(tx: TrabajoDb, companyId: string, ownerId: string): Promise<void> {
    // El restaurante enlazado era de quien se va, no de la empresa.
    await tx.update(companies).set({ restaurantId: null }).where(eq(companies.id, companyId));
    // Con una medida de moderación no se hereda: la empresa volvería a verse.
    const restricted = (await this.ctx.identity.restrictedAmong([ownerId])).has(ownerId);
    const heir = restricted ? undefined : await this.heirOf(tx, companyId);
    if (heir) {
      await tx
        .update(members)
        .set({ role: 'propietario' })
        .where(and(eq(members.companyId, companyId), eq(members.accountId, heir)));
      const name = (await this.profiles.get(heir, tx))?.name ?? '';
      await this.records.add(companyId, null, 'propiedad-heredada', name, {
        db: tx,
        about: heir,
      });
      return;
    }
    const now = this.ctx.clock.now();
    await tx
      .update(companies)
      .set({ closedAt: now, description: '', city: '' })
      .where(eq(companies.id, companyId));
    await tx
      .update(jobs)
      .set({ closedAt: now })
      .where(and(eq(jobs.companyId, companyId), isNull(jobs.closedAt)));
    const theirs = inArray(
      applications.jobId,
      tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.companyId, companyId)),
    );
    // Las candidaturas se bloquean antes que los contratos, como al retirarlas o descartarlas.
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(theirs)
      .orderBy(applications.id)
      .for('update');
    await tx
      .update(contracts)
      .set({ cancelledAt: now, cancelledBy: 'empresa' })
      .where(and(eq(contracts.companyId, companyId), or(unsigned, notWorked(workDay(now)))));
    await tx.update(applications).set({ coverLetter: '', answers: [] }).where(theirs);
    await tx
      .update(applications)
      .set({ status: 'descartada', updatedAt: now })
      .where(
        and(
          theirs,
          ne(applications.status, 'descartada'),
          // Quien llegó a firmar no fue descartado: de su contrato ya se le avisa.
          notExists(
            tx
              .select({ id: contracts.id })
              .from(contracts)
              .where(
                and(
                  eq(contracts.applicationId, applications.id),
                  isNotNull(contracts.workerSignedAt),
                ),
              ),
          ),
        ),
      );
    await tx
      .delete(members)
      .where(and(eq(members.companyId, companyId), eq(members.pending, true)));
  }

  /**
   * Baja de la cuenta: deja de ser miembro, su nombre sale del registro de actividad y las
   * empresas que eran suyas pasan a quien las gestionaba. Todo o nada.
   */
  async purge(accountId: string): Promise<void> {
    await atomically(this.ctx, async (tx) => {
      const mine = await tx
        .select({ id: members.companyId })
        .from(members)
        .where(eq(members.accountId, accountId))
        .orderBy(members.companyId);
      // Mientras se busca quién hereda, nadie entra ni sale del equipo.
      for (const { id } of mine) await takeTurn(tx, teamKey(id));
      const gone = await tx
        .delete(members)
        .where(eq(members.accountId, accountId))
        .returning({ companyId: members.companyId, role: members.role });
      for (const { companyId, role } of gone) {
        if (role === 'propietario') await this.inherit(tx, companyId, accountId);
      }
      await tx
        .update(activity)
        .set({ actorId: null, actorName: '' })
        .where(eq(activity.actorId, accountId));
      await tx
        .update(activity)
        .set({ subject: '', subjectId: null })
        .where(eq(activity.subjectId, accountId));
    });
  }
}
