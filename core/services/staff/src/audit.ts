import type { AuditEntry, AuditPage, StaffMember } from '@lumen/contracts';
import { keyedDigest, pseudonymize } from '@lumen/crypto';
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { StaffContext } from './context';
import { audit, members } from './schema';

export interface AuditInput {
  memberId: string | null;
  /** Qué se hizo, en palabras del panel: «Ficha de usuario», «Decisión de moderación»… */
  action: string;
  /** Cuenta afectada; se guarda seudonimizada. */
  accountId?: string | null;
  caseRef?: string | null;
  /** «Automático» o el nombre de quien aprobó el acceso. */
  approvedBy?: string | null;
}

type AuditRow = typeof audit.$inferSelect;
const GENESIS = 'lumen.staff.audit';

/** Lo que firma cada línea: sus datos y la firma de la anterior. */
const payload = (row: Omit<AuditRow, 'seq' | 'mac'>, previous: string) =>
  JSON.stringify([
    previous,
    row.at.toISOString(),
    row.memberId,
    row.action,
    row.subject,
    row.caseRef,
    row.approvedBy,
  ]);

/** Registro de accesos y acciones del personal (SEC-21, TRV-22). */
export class AuditService {
  constructor(private readonly ctx: StaffContext) {}

  subject(accountId: string): string {
    return pseudonymize(accountId, this.ctx.keys.audit);
  }

  async record(input: AuditInput): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      // Una línea cada vez, para que la cadena no se bifurque.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${GENESIS}))`);
      const [last] = await tx
        .select({ mac: audit.mac })
        .from(audit)
        .orderBy(desc(audit.seq))
        .limit(1);
      const row = {
        at: this.ctx.clock.now(),
        memberId: input.memberId,
        action: input.action,
        subject: input.accountId ? this.subject(input.accountId) : null,
        caseRef: input.caseRef ?? null,
        approvedBy: input.approvedBy ?? null,
      };
      const mac = keyedDigest(payload(row, last?.mac ?? GENESIS), this.ctx.keys.audit);
      await tx.insert(audit).values({ ...row, mac });
    });
  }

  /** Últimas líneas, filtradas por días y por persona; y si la cadena entera sigue intacta. */
  async page(days: number, accountId?: string): Promise<AuditPage> {
    const since = new Date(this.ctx.clock.now().getTime() - days * 86_400_000);
    const rows = await this.ctx.db
      .select({ row: audit, member: members })
      .from(audit)
      .leftJoin(members, eq(members.id, audit.memberId))
      .where(
        and(
          gte(audit.at, since),
          accountId ? eq(audit.subject, this.subject(accountId)) : undefined,
        ),
      )
      .orderBy(desc(audit.seq))
      .limit(200);
    const entries = rows.map(({ row, member }): AuditEntry => ({
      seq: row.seq,
      at: row.at.toISOString(),
      staff: member ? toMember(member) : null,
      action: row.action,
      subject: row.subject,
      caseRef: row.caseRef,
      approvedBy: row.approvedBy,
    }));
    return { entries, intact: await this.verify() };
  }

  /** Recalcula la cadena: una línea cambiada, borrada o insertada a mano la rompe. */
  async verify(): Promise<boolean> {
    const rows = await this.ctx.db.select().from(audit).orderBy(asc(audit.seq));
    let previous = GENESIS;
    for (const row of rows) {
      if (keyedDigest(payload(row, previous), this.ctx.keys.audit) !== row.mac) return false;
      previous = row.mac;
    }
    return true;
  }
}

export const toMember = (row: typeof members.$inferSelect): StaffMember => ({
  id: row.id,
  name: row.name,
  role: row.role,
});
