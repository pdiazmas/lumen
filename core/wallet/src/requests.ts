import {
  LumenError,
  type MoneyRequest,
  type MoneyRequestCreate,
  type MoneyRequestList,
  type MoneyRequestPay,
  type MoneyRequestStatus,
  type Movement,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, or } from 'drizzle-orm';
import type { WalletContext } from './context';
import type { MovementService } from './movements';
import type { PaymentService } from './payments';
import { requests, transfers } from './schema';

type RequestRow = typeof requests.$inferSelect;

const LIST_MAX = 50;

/** Peticiones de dinero (BAN-09): quien la recibe decide si paga; nada se cobra solo. */
export class RequestService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly payments: PaymentService,
    private readonly movements: MovementService,
  ) {}

  async create(ownerId: string, input: MoneyRequestCreate): Promise<MoneyRequest> {
    // Mismas reglas que un pago, con los papeles cambiados: paga la otra persona.
    await this.payments.parties(input.from, ownerId);
    const [row] = await this.ctx.db
      .insert(requests)
      .values({
        id: uuidv7(this.ctx.clock.now().getTime()),
        requesterId: ownerId,
        payerId: input.from,
        amountCents: input.amountCents,
        concept: input.concept,
        status: 'pendiente',
        createdAt: this.ctx.clock.now(),
      })
      .returning();
    const [view] = await this.views(ownerId, [row!]);
    return view!;
  }

  /** Las peticiones hechas y recibidas, de la más reciente a la más antigua. */
  async list(ownerId: string, max = LIST_MAX): Promise<MoneyRequestList> {
    const rows = await this.ctx.db
      .select()
      .from(requests)
      .where(or(eq(requests.requesterId, ownerId), eq(requests.payerId, ownerId)))
      .orderBy(desc(requests.id))
      .limit(max);
    return { requests: await this.views(ownerId, rows) };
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

  /** Paga una petición recibida. El pago y el cambio de estado van juntos o no van. */
  async pay(ownerId: string, id: string, input: MoneyRequestPay): Promise<Movement> {
    const mine = and(eq(requests.id, id), eq(requests.payerId, ownerId));
    const [found] = await this.ctx.db.select().from(requests).where(mine);
    if (!found) throw new LumenError('NOT_FOUND');
    // Las cuentas se resuelven antes de abrir la transacción; el estado se vuelve a mirar dentro,
    // con la petición bloqueada, para que dos pagos a la vez no la paguen dos veces.
    const parties =
      found.status === 'pendiente' ? await this.payments.parties(ownerId, found.requesterId) : null;
    // Pagar una petición es un envío como otro cualquiera: mismas reglas de fraude (SEG-90).
    if (parties) await this.payments.screen(parties.from, parties.to);
    const transfer = await this.ctx.db.transaction(async (tx) => {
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
        {
          to: request.requesterId,
          amountCents: request.amountCents,
          concept: request.concept,
          ...input,
        },
        parties.from,
        parties.to,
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

  /** Al cerrar la cuenta se retira todo lo pendiente en lo que participa. */
  async cancelAll(ownerId: string): Promise<void> {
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
      .set({ status, resolvedAt: this.ctx.clock.now() })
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
      if (!person) return [];
      return {
        id: row.id,
        person,
        mine: row.requesterId === ownerId,
        amountCents: row.amountCents,
        concept: row.concept,
        status: row.status,
        at: row.createdAt.toISOString(),
      };
    });
  }
}
