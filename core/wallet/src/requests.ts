import {
  LumenError,
  PENDING_REQUESTS_MAX,
  REQUESTS_PER_DAY_MAX,
  type MoneyRequest,
  type MoneyRequestCreate,
  type MoneyRequestList,
  type MoneyRequestPay,
  type MoneyRequestStatus,
  type Movement,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, inArray, ne, or, sql } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { Ledger } from './ledger';
import type { MovementService } from './movements';
import type { PaymentService } from './payments';
import { requests, transfers } from './schema';

type RequestRow = typeof requests.$inferSelect;

const LIST_MAX = 50;
const DAY_MS = 24 * 3600_000;

/** Peticiones de dinero (BAN-09): quien la recibe decide si paga; nada se cobra solo. */
export class RequestService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly payments: PaymentService,
    private readonly movements: MovementService,
  ) {}

  async create(ownerId: string, input: MoneyRequestCreate): Promise<MoneyRequest> {
    const known = await this.repeated(this.ctx.db, ownerId, input);
    if (known) return this.mine(ownerId, known);
    await this.payments.assertCanAsk(ownerId, input.from);
    const createdAt = this.ctx.clock.now();
    const [row] = await this.ledger.run(async (tx) => {
      await this.accounts.lock(tx, ownerId);
      const repeated = await this.repeated(tx, ownerId, input);
      if (repeated) return [repeated];
      await this.assertRoom(tx, ownerId, [input.from]);
      return tx
        .insert(requests)
        .values({
          id: uuidv7(createdAt.getTime()),
          requesterId: ownerId,
          payerId: input.from,
          amountCents: input.amountCents,
          concept: input.concept,
          status: 'pendiente',
          operationKey: input.idempotencyKey,
          createdAt,
        })
        .returning();
    });
    return this.mine(ownerId, row!);
  }

  /** Una petición propia recién hecha; si la otra persona ya no está, no se puede enseñar. */
  private async mine(ownerId: string, row: RequestRow): Promise<MoneyRequest> {
    const [view] = await this.views(ownerId, [row]);
    if (!view) throw new LumenError('NOT_FOUND');
    return view;
  }

  /** La petición que ya se hizo con esa clave; con otra cosa dentro, la clave no vale. */
  private async repeated(tx: WalletDb | WalletTx, ownerId: string, input: MoneyRequestCreate) {
    if (!input.idempotencyKey) return null;
    const [row] = await tx
      .select()
      .from(requests)
      .where(
        and(eq(requests.requesterId, ownerId), eq(requests.operationKey, input.idempotencyKey)),
      );
    if (!row) return null;
    const same =
      row.payerId === input.from &&
      row.amountCents === input.amountCents &&
      row.concept === input.concept;
    if (!same) throw new LumenError('CONFLICT');
    return row;
  }

  /**
   * Con la cuenta de quien pide ya bloqueada. Nadie llena la bandeja de otra persona: con unas
   * cuantas peticiones suyas sin contestar no se le pide más, y tampoco retirándolas para volver a
   * pedir: también se cuentan todas las del último día (R7A-04). Las cuentas de quien paga se bloquean
   * también: a quien se está dando de baja no le queda una petición pendiente. Vale igual para las
   * partes de un gasto dividido.
   */
  async assertRoom(tx: WalletTx, requesterId: string, payerIds: string[]): Promise<void> {
    for (const payerId of [...payerIds].sort()) await this.accounts.lock(tx, payerId);
    const pending = eq(requests.status, 'pendiente');
    const today = gte(requests.createdAt, new Date(this.ctx.clock.now().getTime() - DAY_MS));
    const asked = await tx
      .select({
        pending: sql<number>`(count(*) filter (where ${pending}))::int`,
        today: sql<number>`(count(*) filter (where ${today}))::int`,
      })
      .from(requests)
      .where(
        and(
          eq(requests.requesterId, requesterId),
          inArray(requests.payerId, payerIds),
          or(pending, today),
        ),
      )
      .groupBy(requests.payerId);
    if (
      asked.some((one) => one.pending >= PENDING_REQUESTS_MAX || one.today >= REQUESTS_PER_DAY_MAX)
    ) {
      throw new LumenError('RATE_LIMITED');
    }
  }

  /**
   * Las peticiones hechas y recibidas: primero las que esperan respuesta y luego de la más reciente
   * a la más antigua. A quien tenía que pagar no se le enseñan las que le retiraron.
   */
  async list(ownerId: string): Promise<MoneyRequestList> {
    const rows = await this.ctx.db
      .select()
      .from(requests)
      .where(
        or(
          eq(requests.requesterId, ownerId),
          and(eq(requests.payerId, ownerId), ne(requests.status, 'cancelada')),
        ),
      )
      .orderBy(desc(eq(requests.status, 'pendiente')), desc(requests.id))
      .limit(LIST_MAX);
    return { requests: await this.views(ownerId, rows) };
  }

  /** Todas, para la copia de los datos; quien ya no tiene cuenta activa sale sin nombre. */
  async export(ownerId: string) {
    const rows = await this.ctx.db
      .select()
      .from(requests)
      .where(or(eq(requests.requesterId, ownerId), eq(requests.payerId, ownerId)))
      .orderBy(desc(requests.id));
    const shown = new Map((await this.views(ownerId, rows)).map((view) => [view.id, view]));
    return rows.map((row) => shown.get(row.id) ?? { ...this.view(ownerId, row), person: null });
  }

  private view(ownerId: string, row: RequestRow): Omit<MoneyRequest, 'person'> {
    return {
      id: row.id,
      mine: row.requesterId === ownerId,
      amountCents: row.amountCents,
      concept: row.concept,
      status: row.status,
      at: row.createdAt.toISOString(),
    };
  }

  /** Peticiones que alguien espera que pague `ownerId`. */
  async pendingFor(ownerId: string): Promise<MoneyRequest[]> {
    const rows = await this.ctx.db
      .select()
      .from(requests)
      .where(and(eq(requests.payerId, ownerId), eq(requests.status, 'pendiente')))
      .orderBy(desc(requests.id))
      .limit(LIST_MAX);
    return this.views(ownerId, rows);
  }

  /** Las que hizo una persona y se han contestado desde una fecha, para avisarle. */
  async answeredSince(ownerId: string, since: Date) {
    const rows = await this.ctx.db
      .select()
      .from(requests)
      .where(
        and(
          eq(requests.requesterId, ownerId),
          inArray(requests.status, ['pagada', 'rechazada']),
          gte(requests.resolvedAt, since),
        ),
      )
      .orderBy(desc(requests.resolvedAt))
      .limit(LIST_MAX);
    const views = new Map((await this.views(ownerId, rows)).map((view) => [view.id, view]));
    return rows.flatMap(({ id, transferId, resolvedAt }) => {
      const view = views.get(id);
      return view ? [{ ...view, transferId, resolvedAt: resolvedAt! }] : [];
    });
  }

  /** Paga una petición recibida. El pago y el cambio de estado van juntos o no van. */
  async pay(ownerId: string, id: string, input: MoneyRequestPay): Promise<Movement> {
    const mine = and(eq(requests.id, id), eq(requests.payerId, ownerId));
    const [found] = await this.ctx.db.select().from(requests).where(mine);
    if (!found) throw new LumenError('NOT_FOUND');
    // Las cuentas se resuelven antes de abrir la transacción; el estado se vuelve a mirar dentro,
    // con la petición bloqueada, para que dos pagos a la vez no la paguen dos veces.
    const parties =
      found.status === 'pendiente' ? await this.payments.parties(ownerId, found.requesterId) : null;
    const transfer = await this.ledger.run(async (tx) => {
      const [request] = await tx.select().from(requests).where(mine).for('update');
      if (request?.status === 'pagada') {
        // Reintento de la misma operación: se devuelve el pago que ya se hizo.
        const [paid] = await tx
          .select()
          .from(transfers)
          .where(eq(transfers.id, request.transferId!));
        if (paid?.idempotencyKey === input.idempotencyKey) return paid;
      }
      if (request?.status !== 'pendiente' || !parties) throw new LumenError('CONFLICT');
      const row = await this.payments.transfer(
        tx,
        { amountCents: request.amountCents, concept: request.concept, ...input },
        parties.from,
        parties.to,
        // Un pago hecho con otra pantalla y la misma clave no salda la petición.
        { origin: `peticion:${id}` },
      );
      await tx
        .update(requests)
        .set({ status: 'pagada', transferId: row.id, resolvedAt: this.ctx.clock.now() })
        .where(eq(requests.id, id));
      return row;
    });
    return this.movements.get(ownerId, transfer.id);
  }

  /** Quien la recibe la rechaza. */
  decline(ownerId: string, id: string): Promise<void> {
    return this.resolve(eq(requests.payerId, ownerId), id, 'rechazada');
  }

  /** Quien la hizo la retira. */
  cancel(ownerId: string, id: string): Promise<void> {
    return this.resolve(eq(requests.requesterId, ownerId), id, 'cancelada');
  }

  /** Al bloquearse dos personas, sus peticiones pendientes se retiran (NUC-19). */
  async cancelBetween(a: string, b: string): Promise<void> {
    await this.ctx.db
      .update(requests)
      .set({ status: 'cancelada', resolvedAt: this.ctx.clock.now() })
      .where(
        and(
          eq(requests.status, 'pendiente'),
          or(
            and(eq(requests.requesterId, a), eq(requests.payerId, b)),
            and(eq(requests.requesterId, b), eq(requests.payerId, a)),
          ),
        ),
      );
  }

  /** Baja de la cuenta: se retira lo pendiente y lo que escribió la persona. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(requests)
      .set({ concept: '' })
      .where(eq(requests.requesterId, ownerId));
    await this.ctx.db
      .update(requests)
      .set({ status: 'cancelada', resolvedAt: this.ctx.clock.now() })
      .where(
        and(
          eq(requests.status, 'pendiente'),
          or(eq(requests.requesterId, ownerId), eq(requests.payerId, ownerId)),
        ),
      );
  }

  private async resolve(
    mine: ReturnType<typeof eq>,
    id: string,
    status: MoneyRequestStatus,
  ): Promise<void> {
    const changed = await this.ctx.db
      .update(requests)
      // Suelta su clave: pedir luego lo mismo es otra petición, no un reintento de esta (R7B-01).
      .set({ status, resolvedAt: this.ctx.clock.now(), operationKey: null })
      .where(and(eq(requests.id, id), mine, eq(requests.status, 'pendiente')))
      .returning({ id: requests.id });
    if (!changed.length) throw new LumenError('NOT_FOUND');
  }

  /** Cada petición vista por `ownerId`; las de quien ya no tiene cuenta activa no se enseñan. */
  private async views(ownerId: string, rows: RequestRow[]): Promise<MoneyRequest[]> {
    const otherOf = (row: RequestRow) =>
      row.requesterId === ownerId ? row.payerId : row.requesterId;
    const people = await this.ctx.identity.profiles([...new Set(rows.map(otherOf))]);
    const profileOf = new Map(people.map((p) => [p.accountId, p]));
    return rows.flatMap((row) => {
      const person = profileOf.get(otherOf(row));
      return person ? { ...this.view(ownerId, row), person } : [];
    });
  }
}
