import { LumenError, type Split, type SplitCreate } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import type { WalletContext } from './context';
import type { PaymentService } from './payments';
import type { RequestService } from './requests';
import { requests, splits } from './schema';

export const SPLITS_SHOWN = 30;

/**
 * Dividir un gasto (BAN-12): se reparte a partes iguales y a cada persona le llega una petición de
 * dinero normal, que paga o rechaza. Aquí solo se ve quién ha pagado ya.
 */
export class SplitService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly payments: PaymentService,
    private readonly requests: RequestService,
  ) {}

  async create(ownerId: string, input: SplitCreate): Promise<Split> {
    // Las mismas reglas que pedir dinero a cada una: con cuenta abierta y sin bloqueos.
    for (const person of input.people) await this.payments.parties(person, ownerId);
    const shareCents = Math.floor(input.totalCents / (input.people.length + 1));
    if (shareCents < 1) throw new LumenError('VALIDATION_FAILED');
    const createdAt = this.ctx.clock.now();
    const id = uuidv7(createdAt.getTime());
    await this.ctx.db.transaction(async (tx) => {
      await this.requests.assertRoom(tx, ownerId, input.people);
      await tx.insert(splits).values({
        id,
        ownerId,
        concept: input.concept,
        totalCents: input.totalCents,
        shareCents,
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
          splitId: id,
          createdAt,
        })),
      );
    });
    const [split] = await this.list(ownerId, 1);
    return split!;
  }

  /** Mis gastos divididos, del último al primero, con el estado de cada parte; sin tope, todos. */
  async list(ownerId: string, limit?: number): Promise<Split[]> {
    const mine = this.ctx.db
      .select()
      .from(splits)
      .where(eq(splits.ownerId, ownerId))
      .orderBy(desc(splits.id));
    const rows = await (limit === undefined ? mine : mine.limit(limit));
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
    return rows.map((row) => ({
      id: row.id,
      concept: row.concept,
      totalCents: row.totalCents,
      shareCents: row.shareCents,
      // Quien ya no tiene cuenta activa no se enseña, como en las peticiones.
      shares: parts
        .filter((part) => part.splitId === row.id)
        .flatMap((part) => {
          const person = profileOf.get(part.payerId);
          return person ? [{ person, status: part.status }] : [];
        }),
      at: row.createdAt.toISOString(),
    }));
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.update(splits).set({ concept: '' }).where(eq(splits.ownerId, ownerId));
  }
}
