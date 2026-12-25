import {
  LumenError,
  SUPPORT_OPEN_MAX,
  type CenterSource,
  type Notice,
  type StaffSupportCase,
  type SupportCase,
  type SupportMessage,
  type SupportOpen,
  type SupportWrite,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, gt, isNotNull, max, min, ne, sql } from 'drizzle-orm';
import type { SupportAgent, SupportContext, SupportDb } from './context';
import { cases, messages } from './schema';

type CaseRow = typeof cases.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

/** Caso para el panel, sin el nombre de usuario: lo pone la identidad. */
export type QueuedCase = Omit<StaffSupportCase, 'username'>;

const NOTICE_DAYS = 30;
/** Lo más que devuelve de una vez la cola del panel. */
const QUEUE_PAGE = 100;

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
    waitingSince: row.waitingSince?.toISOString() ?? null,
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

  /** Con el mismo `id` es el mismo caso: quien lo manda no supo si había llegado. */
  async open(
    accountId: string,
    { id = uuidv7(), topic, subject, text }: SupportOpen,
  ): Promise<SupportCase> {
    const now = this.ctx.clock.now();
    const row = await this.ctx.db.transaction(async (tx) => {
      // De uno en uno por persona, para que varios a la vez no pasen del tope.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${accountId}))`);
      const [sent] = await tx.select().from(cases).where(eq(cases.id, id));
      if (sent?.accountId === accountId) return sent;
      const open = await tx.$count(
        cases,
        and(
          eq(cases.accountId, accountId),
          ne(cases.status, 'resuelto'),
          isNotNull(cases.waitingSince),
        ),
      );
      if (sent || open >= SUPPORT_OPEN_MAX) throw new LumenError('CONFLICT');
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
  async write(
    accountId: string,
    caseId: string,
    { id = uuidv7(), text }: SupportWrite,
  ): Promise<void> {
    const row = await this.owned(accountId, caseId);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const written = await tx
        .insert(messages)
        .values({ id, caseId, text, sentAt: now })
        .onConflictDoNothing()
        .returning({ id: messages.id });
      // Ya había llegado: es el mismo mensaje, repetido porque se cortó la red.
      if (written.length === 0) return;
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
  async queue(): Promise<{ cases: QueuedCase[]; total: number }> {
    const open = ne(cases.status, 'resuelto');
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(open)
      .orderBy(asc(cases.waitingSince), asc(cases.updatedAt))
      .limit(QUEUE_PAGE);
    return {
      cases: rows.map((r) => this.toStaffCase(r)),
      total: await this.ctx.db.$count(cases, open),
    };
  }

  /** Los últimos resueltos, por si hay que reabrir alguno. */
  async resolved(): Promise<QueuedCase[]> {
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(eq(cases.status, 'resuelto'))
      .orderBy(desc(cases.updatedAt))
      .limit(QUEUE_PAGE);
    return rows.map((r) => this.toStaffCase(r));
  }

  /** Números de los casos sin resolver de una cuenta: justifican un acceso temporal (SEC-21). */
  async openRefs(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ seq: cases.seq })
      .from(cases)
      .where(and(eq(cases.accountId, accountId), ne(cases.status, 'resuelto')));
    return rows.map((r) => supportRef(r.seq));
  }

  /** El caso de un número S-n. */
  async byRef(seq: number): Promise<string> {
    const [row] = await this.ctx.db.select({ id: cases.id }).from(cases).where(eq(cases.seq, seq));
    if (!row) throw new LumenError('NOT_FOUND');
    return row.id;
  }

  /** Caso para comprobar el acceso, sin leer la conversación. */
  async summary(caseId: string): Promise<QueuedCase> {
    return this.toStaffCase(await this.find(caseId));
  }

  async detail(caseId: string) {
    const row = await this.find(caseId);
    return { case: this.toStaffCase(row), messages: await this.messagesOf(caseId) };
  }

  /** `seenAt`: el `updatedAt` del caso que leyó quien contesta; si ha cambiado, CONFLICT. */
  async reply(agent: SupportAgent, caseId: string, text: string, seenAt: Date): Promise<void> {
    const now = this.ctx.clock.now();
    const [firstName] = agent.name.trim().split(/\s+/);
    await this.ctx.db.transaction(async (tx) => {
      await this.change(tx, caseId, seenAt, { status: 'en-revision', waitingSince: null });
      await tx.insert(messages).values({
        id: uuidv7(),
        caseId,
        staffId: agent.id,
        staffName: firstName ?? agent.name,
        text,
        sentAt: now,
      });
    });
  }

  /** Igual que `reply`: no se cierra un caso con un mensaje que nadie ha leído. */
  async resolve(caseId: string, seenAt: Date): Promise<void> {
    await this.change(this.ctx.db, caseId, seenAt, { status: 'resuelto', waitingSince: null });
  }

  /** Deshace un cierre por error: el caso vuelve a la cola del equipo. */
  async reopen(caseId: string): Promise<void> {
    const now = this.ctx.clock.now();
    const reopened = await this.ctx.db
      .update(cases)
      .set({ status: 'en-revision', waitingSince: now, updatedAt: now })
      .where(and(eq(cases.id, caseId), eq(cases.status, 'resuelto')))
      .returning({ id: cases.id });
    if (reopened.length === 0) throw new LumenError('CONFLICT');
  }

  private async change(
    db: SupportDb,
    caseId: string,
    seenAt: Date,
    values: Pick<CaseRow, 'status' | 'waitingSince'>,
  ): Promise<void> {
    const changed = await db
      .update(cases)
      .set({ ...values, updatedAt: this.ctx.clock.now() })
      .where(and(eq(cases.id, caseId), eq(cases.updatedAt, seenAt), ne(cases.status, 'resuelto')))
      .returning({ id: cases.id });
    if (changed.length === 0) throw new LumenError('CONFLICT');
  }

  /** Borra los casos de una cuenta que se ha borrado, con sus mensajes (SEC-32). */
  async purgeAccount(accountId: string): Promise<void> {
    await this.ctx.db.delete(cases).where(eq(cases.accountId, accountId));
  }

  /** Pendientes de respuesta del equipo y cuánto lleva el más antiguo (d-adm-resumen). */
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

  /** Aviso cuando el equipo contesta o cierra el caso (sin el texto: el móvil pone el título). */
  center(): CenterSource {
    return {
      topic: 'seguridad',
      notices: async ({ accountId }) => {
        const since = new Date(this.ctx.clock.now().getTime() - NOTICE_DAYS * 86_400_000);
        // Uno por caso, con la fecha de lo último que hizo el equipo: tres mensajes no son tres avisos.
        const { id: ref, status, updatedAt } = cases;
        const rows = await this.ctx.db
          .select({ ref, status, updatedAt, repliedAt: max(messages.sentAt) })
          .from(cases)
          .leftJoin(messages, and(eq(messages.caseId, cases.id), isNotNull(messages.staffId)))
          .where(and(eq(cases.accountId, accountId), gt(cases.updatedAt, since)))
          .groupBy(cases.id);
        return rows.flatMap((row): Notice[] => {
          const resolved = row.status === 'resuelto';
          const at = resolved ? row.updatedAt : row.repliedAt;
          if (!at || at <= since) return [];
          return [
            {
              id: `seguridad.soporte:${row.ref}`,
              topic: 'seguridad',
              kind: 'seguridad.soporte',
              actors: [],
              others: 0,
              ref: row.ref,
              detail: resolved ? 'resuelto' : null,
              at: at.toISOString(),
            },
          ];
        });
      },
    };
  }

  private toStaffCase(row: CaseRow): QueuedCase {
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
