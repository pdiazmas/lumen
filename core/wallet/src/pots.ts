import {
  LumenError,
  POTS_MAX,
  type Pot,
  type PotCreate,
  type PotList,
  type PotMove,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { Ledger } from './ledger';
import { accounts, pots } from './schema';

type PotRow = typeof pots.$inferSelect;

/** Huchas (BAN-13): dinero apartado de la cuenta, en cuentas propias del libro. */
export class PotService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accountService: AccountService,
    private readonly ledger: Ledger,
  ) {}

  private open(ownerId: string, db: WalletDb | WalletTx = this.ctx.db) {
    return db
      .select()
      .from(pots)
      .where(and(eq(pots.ownerId, ownerId), isNull(pots.closedAt)))
      .orderBy(asc(pots.id));
  }

  private async view(row: PotRow): Promise<Pot> {
    return {
      id: row.id,
      name: row.name,
      goalCents: row.goalCents,
      balanceCents: await this.ledger.balance(row.id),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(ownerId: string): Promise<PotList> {
    await this.accountService.require(ownerId);
    const items = await Promise.all((await this.open(ownerId)).map((row) => this.view(row)));
    return { pots: items, totalCents: items.reduce((sum, pot) => sum + pot.balanceCents, 0) };
  }

  /** También las cerradas, para la copia de datos. */
  async export(ownerId: string) {
    const rows = await this.ctx.db
      .select()
      .from(pots)
      .where(eq(pots.ownerId, ownerId))
      .orderBy(asc(pots.id));
    return Promise.all(
      rows.map(async (row) => ({
        ...(await this.view(row)),
        closedAt: row.closedAt?.toISOString() ?? null,
      })),
    );
  }

  async create(ownerId: string, input: PotCreate): Promise<Pot> {
    const createdAt = this.ctx.clock.now();
    const id = uuidv7(createdAt.getTime());
    const row = await this.ledger.run(async (tx) => {
      await this.accountService.lock(tx, ownerId);
      const repeated = await this.repeated(tx, ownerId, input);
      if (repeated) return repeated;
      if ((await this.open(ownerId, tx)).length >= POTS_MAX) throw new LumenError('CONFLICT');
      await tx.insert(accounts).values({ id, providerRef: `pot:${id}`, openedAt: createdAt });
      const [pot] = await tx
        .insert(pots)
        .values({
          id,
          ownerId,
          name: input.name,
          goalCents: input.goalCents,
          operationKey: input.idempotencyKey,
          createdAt,
        })
        .returning();
      return pot!;
    });
    return this.view(row);
  }

  /** La que ya se creó con esa clave: repetir tras un corte no crea otra. */
  private async repeated(tx: WalletTx, ownerId: string, input: PotCreate): Promise<PotRow | null> {
    if (!input.idempotencyKey) return null;
    const [row] = await tx
      .select()
      .from(pots)
      .where(and(eq(pots.ownerId, ownerId), eq(pots.operationKey, input.idempotencyKey)));
    if (!row) return null;
    if (row.name !== input.name || row.goalCents !== input.goalCents) {
      throw new LumenError('CONFLICT');
    }
    return row;
  }

  /** La hucha abierta de su dueño, bloqueada hasta que acabe la transacción. */
  private async locked(tx: WalletTx, ownerId: string, potId: string): Promise<PotRow> {
    const [row] = await tx
      .select()
      .from(pots)
      .where(and(eq(pots.id, potId), eq(pots.ownerId, ownerId), isNull(pots.closedAt)))
      .for('update');
    // La hucha de otra persona no existe para quien pregunta.
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Mete dinero en la hucha (`in`) o lo devuelve a la cuenta (`out`). */
  async move(ownerId: string, potId: string, input: PotMove, direction: 'in' | 'out') {
    const [main, potAccount] = await Promise.all([
      this.accountService.require(ownerId),
      this.accountService.byId(potId),
    ]);
    if (!potAccount) throw new LumenError('NOT_FOUND');
    const row = await this.ledger.run(async (tx) => {
      const pot = await this.locked(tx, ownerId, potId);
      await this.ledger.post(tx, {
        kind: 'hucha',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: direction === 'in' ? main : potAccount,
        credit: direction === 'in' ? potAccount : main,
        amountCents: input.amountCents,
        concept: '',
      });
      return pot;
    });
    return this.view(row);
  }

  /** Cierra la hucha y devuelve a la cuenta lo que tuviera. */
  async close(ownerId: string, potId: string): Promise<void> {
    const [main, potAccount] = await Promise.all([
      this.accountService.require(ownerId),
      this.accountService.byId(potId),
    ]);
    if (!potAccount) throw new LumenError('NOT_FOUND');
    await this.ledger.run(async (tx) => {
      await this.locked(tx, ownerId, potId);
      const balanceCents = await this.ledger.balance(potId, tx);
      if (balanceCents > 0) {
        await this.ledger.post(tx, {
          kind: 'hucha',
          initiatorId: ownerId,
          // Una clave nueva cada vez: el identificador de la hucha lo conoce el móvil y podría gastarla.
          idempotencyKey: uuidv7(),
          debit: potAccount,
          credit: main,
          amountCents: balanceCents,
          concept: '',
        });
      }
      // Suelta su clave: crear luego otra igual no es un reintento de esta (R7B-01).
      await tx
        .update(pots)
        .set({ closedAt: this.ctx.clock.now(), operationKey: null })
        .where(eq(pots.id, potId));
    });
  }

  /** Lo que hay guardado entre todas las huchas abiertas. */
  async savedCents(ownerId: string, tx: WalletTx): Promise<number> {
    let total = 0;
    for (const row of await this.open(ownerId, tx)) total += await this.ledger.balance(row.id, tx);
    return total;
  }

  /** Baja de la cuenta de LUMEN: las huchas se cierran y pierden su nombre. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(pots)
      .set({ closedAt: sql`coalesce(${pots.closedAt}, ${this.ctx.clock.now()})`, name: '' })
      .where(eq(pots.ownerId, ownerId));
  }
}
