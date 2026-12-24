import {
  LumenError,
  SUPPORT_OPEN_MAX,
  type CenterSource,
  type Notice,
  type StaffSupportCase,
  type SupportCase,
  type SupportMessage,
  type SupportOpen,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, gt, isNotNull, max, min, ne } from 'drizzle-orm';
import type { SupportAgent, SupportContext } from './context';
import { cases, messages } from './schema';

type CaseRow = typeof cases.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

const NOTICE_DAYS = 30;

export const supportRef = (seq: number) => `S-${seq}`;

const minutesSince = (date: Date, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));

function toCase(row: CaseRow): SupportCase {
  return {
    id: row.id,
    ref: supportRef(row.seq),
    topic: row.topic,
    subject: row.subject,
    status: row.status,
    awaiting: row.waitingSince ? 'equipo' : 'persona',
    openedAt: row.openedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const toMessage = (row: MessageRow): SupportMessage => ({
  id: row.id,
  from: row.staffId ? 'equipo' : 'persona',
  staffName: row.staffName,
  text: row.text,
  sentAt: row.sentAt.toISOString(),
});

/** Casos de soporte con su conversación (TRV-08). Cada persona ve solo los suyos. */
export class SupportService {
  constructor(private readonly ctx: SupportContext) {}

  async open(accountId: string, { topic, subject, text }: SupportOpen): Promise<SupportCase> {
    const [open] = await this.ctx.db
      .select({ n: count() })
      .from(cases)
      .where(and(eq(cases.accountId, accountId), ne(cases.status, 'resuelto')));
    if ((open?.n ?? 0) >= SUPPORT_OPEN_MAX) throw new LumenError('CONFLICT');
    const now = this.ctx.clock.now();
    const id = uuidv7();
    const row = await this.ctx.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(cases)
        .values({ id, accountId, topic, subject, waitingSince: now, openedAt: now, updatedAt: now })
        .returning();
      await tx.insert(messages).values({ id: uuidv7(), caseId: id, text, sentAt: now });
      return created!;
    });
    return toCase(row);
  }

  async mine(accountId: string): Promise<SupportCase[]> {
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(eq(cases.accountId, accountId))
      .orderBy(desc(cases.updatedAt));
    return rows.map(toCase);
  }

  async thread(accountId: string, caseId: string) {
    const row = await this.owned(accountId, caseId);
    return { case: toCase(row), messages: await this.messagesOf(caseId) };
  }

  /** Los casos de la cuenta con su conversación, para la copia de datos (NUC-17). */
  async export(accountId: string) {
    const own = await this.mine(accountId);
    return Promise.all(
      own.map(async (item) => ({ case: item, messages: await this.messagesOf(item.id) })),
    );
  }

  /** Escribir en un caso resuelto lo vuelve a abrir. */
  async write(accountId: string, caseId: string, text: string): Promise<void> {
    const row = await this.owned(accountId, caseId);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(messages).values({ id: uuidv7(), caseId, text, sentAt: now });
      await tx
        .update(cases)
        .set({
          status: row.status === 'resuelto' ? 'abierto' : row.status,
          waitingSince: row.waitingSince ?? now,
          updatedAt: now,
        })
        .where(eq(cases.id, caseId));
    });
  }

  // --- Panel del personal ---

  /** Cola: primero lo que más tiempo lleva esperando respuesta del equipo. */
  async queue(): Promise<StaffSupportCase[]> {
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(ne(cases.status, 'resuelto'))
      .orderBy(asc(cases.waitingSince), asc(cases.updatedAt));
    return rows.map((r) => this.toStaffCase(r));
  }

  async detail(caseId: string) {
    const row = await this.find(caseId);
    return { case: this.toStaffCase(row), messages: await this.messagesOf(caseId) };
  }

  async reply(agent: SupportAgent, caseId: string, text: string): Promise<void> {
    const row = await this.find(caseId);
    if (row.status === 'resuelto') throw new LumenError('CONFLICT');
    const now = this.ctx.clock.now();
    const [firstName] = agent.name.trim().split(/\s+/);
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(messages).values({
        id: uuidv7(),
        caseId,
        staffId: agent.id,
        staffName: firstName ?? agent.name,
        text,
        sentAt: now,
      });
      await tx
        .update(cases)
        .set({ status: 'en-revision', waitingSince: null, updatedAt: now })
        .where(eq(cases.id, caseId));
    });
  }

  async resolve(caseId: string): Promise<void> {
    await this.find(caseId);
    await this.ctx.db
      .update(cases)
      .set({ status: 'resuelto', waitingSince: null, updatedAt: this.ctx.clock.now() })
      .where(eq(cases.id, caseId));
  }

  /** Pendientes de respuesta del equipo y cuánto lleva el más antiguo (d-adm-resumen). */
  /** Borra los casos de una cuenta que se ha borrado, con sus mensajes (SEC-32). */
  async purgeAccount(accountId: string): Promise<void> {
    await this.ctx.db.delete(cases).where(eq(cases.accountId, accountId));
  }

  async stats(): Promise<{ pending: number; oldestMinutes: number | null }> {
    const [row] = await this.ctx.db
      .select({ n: count(), oldest: min(cases.waitingSince) })
      .from(cases)
      .where(and(ne(cases.status, 'resuelto'), isNotNull(cases.waitingSince)));
    const oldest = row?.oldest ? new Date(row.oldest) : null;
    return {
      pending: row?.n ?? 0,
      oldestMinutes: oldest ? minutesSince(oldest, this.ctx.clock.now()) : null,
    };
  }

  /** Aviso en el centro cuando el equipo contesta (sin el texto: el móvil pone el título). */
  center(): CenterSource {
    return {
      topic: 'seguridad',
      notices: async ({ accountId }) => {
        const since = new Date(this.ctx.clock.now().getTime() - NOTICE_DAYS * 86_400_000);
        // Un aviso por caso, con la fecha de la última respuesta: tres mensajes no son tres avisos.
        const rows = await this.ctx.db
          .select({ caseId: messages.caseId, sentAt: max(messages.sentAt) })
          .from(messages)
          .innerJoin(cases, eq(cases.id, messages.caseId))
          .where(
            and(
              eq(cases.accountId, accountId),
              isNotNull(messages.staffId),
              gt(messages.sentAt, since),
            ),
          )
          .groupBy(messages.caseId);
        return rows.map((r): Notice => ({
          id: `seguridad.soporte:${r.caseId}`,
          topic: 'seguridad',
          kind: 'seguridad.soporte',
          actors: [],
          others: 0,
          ref: r.caseId,
          detail: null,
          at: r.sentAt!.toISOString(),
        }));
      },
    };
  }

  private toStaffCase(row: CaseRow): StaffSupportCase {
    return {
      ...toCase(row),
      accountId: row.accountId,
      waitingMinutes: row.waitingSince
        ? minutesSince(row.waitingSince, this.ctx.clock.now())
        : null,
    };
  }

  private async messagesOf(caseId: string) {
    const rows = await this.ctx.db
      .select()
      .from(messages)
      .where(eq(messages.caseId, caseId))
      .orderBy(asc(messages.sentAt), asc(messages.id));
    return rows.map(toMessage);
  }

  private async find(caseId: string): Promise<CaseRow> {
    const rows = await this.ctx.db.select().from(cases).where(eq(cases.id, caseId)).limit(1);
    if (rows[0]) return rows[0];
    throw new LumenError('NOT_FOUND');
  }

  /** Un caso ajeno responde igual que uno que no existe. */
  private async owned(accountId: string, caseId: string): Promise<CaseRow> {
    const row = await this.find(caseId);
    if (row.accountId !== accountId) throw new LumenError('NOT_FOUND');
    return row;
  }
}
