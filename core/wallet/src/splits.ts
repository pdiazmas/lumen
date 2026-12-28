import { LumenError, type Split, type SplitCreate } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { Ledger } from './ledger';
import type { PaymentService } from './payments';
import type { RequestService } from './requests';
import { requests, splits } from './schema';

/**
 * Dividir un gasto (BAN-12): se reparte a partes iguales y a cada persona le llega una petición de
 * dinero normal, que paga o rechaza. Aquí solo se ve quién ha pagado ya.
 */
export class SplitService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly payments: PaymentService,
    private readonly requests: RequestService,
  ) {}

  async create(ownerId: string, input: SplitCreate): Promise<Split> {
    const known = await this.repeated(this.ctx.db, ownerId, input);
    if (known) return (await this.list(ownerId, known))[0]!;
    // Las mismas reglas que pedir dinero a cada una: con cuenta abierta y sin bloqueos.
    for (const person of input.people) await this.payments.assertCanAsk(ownerId, person);
    const shareCents = Math.floor(input.totalCents / (input.people.length + 1));
    if (shareCents < 1) throw new LumenError('VALIDATION_FAILED');
    const createdAt = this.ctx.clock.now();
    const newId = uuidv7(createdAt.getTime());
    const id = await this.ledger.run(async (tx) => {
      await this.accounts.lockAll(tx, [ownerId, ...input.people]);
      const repeated = await this.repeated(tx, ownerId, input);
      if (repeated) return repeated;
      await this.requests.assertRoom(tx, ownerId, input.people);
      await tx.insert(splits).values({
        id: newId,
        ownerId,
        concept: input.concept,
        totalCents: input.totalCents,
        shareCents,
        operationKey: input.idempotencyKey,
        createdAt,
      });
      await tx.insert(requests).values(
        input.people.map((payerId) => ({
          id: uuidv7(createdAt.getTime()),
          requesterId: ownerId,
          payerId,
          amountCents: shareCents,
          concept: input.concept,
          status: 'pendiente' as const,
          splitId: newId,
          createdAt,
        })),
      );
      return newId;
    });
    const [split] = await this.list(ownerId, id);
    return split!;
  }

  /** El gasto que ya se dividió con esa clave; con otros datos, la clave no vale. */
  private async repeated(tx: WalletDb | WalletTx, ownerId: string, input: SplitCreate) {
    if (!input.idempotencyKey) return null;
    const [row] = await tx
      .select()
      .from(splits)
      .where(and(eq(splits.ownerId, ownerId), eq(splits.operationKey, input.idempotencyKey)));
    if (!row) return null;
    const parts = await tx
      .select({ payerId: requests.payerId })
      .from(requests)
      .where(eq(requests.splitId, row.id));
    const same =
      row.totalCents === input.totalCents &&
      row.concept === input.concept &&
      parts.length === input.people.length &&
      parts.every((part) => input.people.includes(part.payerId));
    if (!same) throw new LumenError('CONFLICT');
    return row.id;
  }

  /** Mis gastos divididos, del último al primero, con el estado de cada parte; o solo uno. */
  async list(ownerId: string, id?: string): Promise<Split[]> {
    const rows = await this.ctx.db
      .select()
      .from(splits)
      .where(and(eq(splits.ownerId, ownerId), id ? eq(splits.id, id) : undefined))
      .orderBy(desc(splits.id));
    if (!rows.length) return [];
    const parts = await this.ctx.db
      .select()
      .from(requests)
      .where(
        inArray(
          requests.splitId,
          rows.map((row) => row.id),
        ),
      );
    const people = await this.ctx.identity.profiles([...new Set(parts.map((p) => p.payerId))]);
    const profileOf = new Map(people.map((person) => [person.accountId, person]));
    return rows.map((row) => {
      const shares = parts
        .filter((part) => part.splitId === row.id)
        .map(({ payerId, status }) => ({ person: profileOf.get(payerId), status }));
      // Quien ya no tiene cuenta activa va sin nombre: su parte sigue contando.
      const unnamed = shares.filter(({ person }) => !person).map(({ status }) => status);
      return {
        id: row.id,
        concept: row.concept,
        totalCents: row.totalCents,
        shareCents: row.shareCents,
        shares: shares.flatMap(({ person, status }) => (person ? [{ person, status }] : [])),
        ...(unnamed.length && { unnamed }),
        at: row.createdAt.toISOString(),
      };
    });
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.update(splits).set({ concept: '' }).where(eq(splits.ownerId, ownerId));
  }
}
