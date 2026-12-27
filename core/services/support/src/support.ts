import {
  LumenError,
  SUPPORT_CONTACT_OPEN_MAX,
  SUPPORT_OPEN_MAX,
  type CenterSource,
  type Notice,
  type StaffSupportCase,
  type SupportCase,
  type SupportContact,
  type SupportContacted,
  type SupportMessage,
  type SupportOpen,
  type SupportWrite,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  max,
  min,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SupportAgent, SupportContext, SupportDb } from './context';
import { cases, messages } from './schema';

type CaseRow = typeof cases.$inferSelect;
/** Quién abre el caso: una cuenta o, sin entrar en ninguna, un correo. */
type Sender = Pick<CaseRow, 'accountId' | 'contactEmail'>;
type MessageRow = typeof messages.$inferSelect;

/** Caso para el panel, sin el nombre de usuario: lo pone la identidad. */
export type QueuedCase = Omit<StaffSupportCase, 'username'>;

const NOTICE_DAYS = 30;
/** Lo que se guarda, ya resuelto, lo que escribió alguien sin cuenta (docs/RETENCION.md). */
export const CONTACT_KEEP_DAYS = 90;
/** Y sin resolver: a quien no se contestó en medio año ya no le sirve la respuesta. */
export const CONTACT_WAIT_DAYS = 180;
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

/** Los de una cuenta y los que se escribieron sin entrar con su correo. */
const ownedBy = (accountId: string, email?: string | null) =>
  or(
    eq(cases.accountId, accountId),
    email ? eq(cases.contactEmail, email.toLowerCase()) : undefined,
  );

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
  async open(accountId: string, { topic, subject, ...message }: SupportOpen): Promise<SupportCase> {
    const from = { accountId, contactEmail: null };
    return toCase(await this.create(from, { topic, subject }, message));
  }

  /** De quien no puede entrar en su cuenta. No dice si con ese correo hay alguna. */
  async contact({
    email,
    language,
    subject,
    ...message
  }: SupportContact): Promise<SupportContacted> {
    const from = { accountId: null, contactEmail: email.toLowerCase() };
    const row = await this.create(from, { topic: 'nucleo', subject, language }, message);
    return { ref: supportRef(row.seq) };
  }

  private create(
    from: Sender,
    about: Pick<typeof cases.$inferInsert, 'topic' | 'subject' | 'language'>,
    { id = uuidv7(), text }: SupportWrite,
  ): Promise<CaseRow> {
    const now = this.ctx.clock.now();
    const own = from.accountId
      ? eq(cases.accountId, from.accountId)
      : eq(cases.contactEmail, from.contactEmail!);
    return this.ctx.db.transaction(async (tx) => {
      // De uno en uno por persona, para que varios a la vez no pasen del tope.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${from.accountId ?? from.contactEmail}))`,
      );
      const [sent] = await tx
        .select()
        .from(cases)
        .where(and(eq(cases.id, id), own));
      if (sent) return sent;
      const open = await tx.$count(
        cases,
        and(own, ne(cases.status, 'resuelto'), isNotNull(cases.waitingSince)),
      );
      if (open >= (from.accountId ? SUPPORT_OPEN_MAX : SUPPORT_CONTACT_OPEN_MAX))
        throw new LumenError('CONFLICT');
      const [created] = await tx
        .insert(cases)
        .values({ id, ...from, ...about, waitingSince: now, openedAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning();
      if (!created) throw new LumenError('CONFLICT');
      await tx.insert(messages).values({ id: uuidv7(), caseId: id, text, sentAt: now });
      return created;
    });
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

  /**
   * Los casos de la cuenta con su conversación, para la copia de datos (NUC-17). También los que se
   * escribieron sin entrar con su correo (`email`): él los recibe.
   */
  async export(accountId: string, email?: string | null) {
    const own = await this.ctx.db
      .select()
      .from(cases)
      .where(ownedBy(accountId, email))
      .orderBy(desc(cases.updatedAt));
    return Promise.all(
      own.map(async (row) => ({ case: toCase(row), messages: await this.messagesOf(row.id) })),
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
    return {
      case: this.toStaffCase(row),
      messages: await this.messagesOf(caseId),
      email: row.contactEmail,
    };
  }

  /**
   * `seenAt`: el `updatedAt` del caso que leyó quien contesta; si ha cambiado, CONFLICT. A quien
   * escribió sin entrar le llega por correo y el caso se cierra: allí no hay dónde seguirlo.
   */
  async reply(agent: SupportAgent, caseId: string, text: string, seenAt: Date): Promise<void> {
    const now = this.ctx.clock.now();
    const [firstName] = agent.name.trim().split(/\s+/);
    await this.ctx.db.transaction(async (tx) => {
      const { contactEmail, language, seq } = await this.find(caseId, tx);
      const status = contactEmail ? 'resuelto' : 'en-revision';
      await this.change(tx, caseId, seenAt, { status, waitingSince: null });
      await tx.insert(messages).values({
        id: uuidv7(),
        caseId,
        staffId: agent.id,
        staffName: firstName ?? agent.name,
        text,
        sentAt: now,
      });
      // Lo último: si el correo no sale, no queda como contestado.
      if (contactEmail)
        await this.ctx.sender.send(
          { channel: 'email', address: contactEmail, language: language ?? undefined },
          'support_reply',
          { ref: supportRef(seq), text },
        );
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
  async purgeAccount(accountId: string, email?: string | null): Promise<void> {
    await this.ctx.db.delete(cases).where(ownedBy(accountId, email));
  }

  /** Quien escribió sin cuenta no tiene dónde borrarlo: lo pide y lo hace el equipo. */
  async remove(caseId: string): Promise<void> {
    const removed = await this.ctx.db
      .delete(cases)
      .where(and(eq(cases.id, caseId), isNull(cases.accountId)))
      .returning({ id: cases.id });
    if (removed.length === 0) throw new LumenError('NOT_FOUND');
  }

  /** Lo que escribió alguien sin cuenta no se va con ninguna: tiene su propio plazo. */
  async purgeExpired(): Promise<void> {
    const before = (days: number) =>
      lt(cases.updatedAt, new Date(this.ctx.clock.now().getTime() - days * 86_400_000));
    await this.ctx.db
      .delete(cases)
      .where(
        and(
          isNull(cases.accountId),
          or(
            and(eq(cases.status, 'resuelto'), before(CONTACT_KEEP_DAYS)),
            before(CONTACT_WAIT_DAYS),
          ),
        ),
      );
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

  private async find(caseId: string, db: SupportDb = this.ctx.db): Promise<CaseRow> {
    const rows = await db.select().from(cases).where(eq(cases.id, caseId)).limit(1);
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
