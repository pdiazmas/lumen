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
import type { WalletContext, WalletTx } from './context';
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

  private open(ownerId: string) {
    return this.ctx.db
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
    await this.accountService.require(ownerId);
    if ((await this.open(ownerId)).length >= POTS_MAX) throw new LumenError('CONFLICT');
    const createdAt = this.ctx.clock.now();
    const id = uuidv7(createdAt.getTime());
    const row = await this.ctx.db.transaction(async (tx) => {
      await tx.insert(accounts).values({ id, providerRef: `pot:${id}`, openedAt: createdAt });
      const [pot] = await tx
        .insert(pots)
        .values({ id, ownerId, name: input.name, goalCents: input.goalCents, createdAt })
        .returning();
      return pot!;
    });
    return this.view(row);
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
    const row = await this.ctx.db.transaction(async (tx) => {
      const pot = await this.locked(tx, ownerId, potId);
      await this.ledger.post(tx, {
        kind: 'hucha',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: direction === 'in' ? main : potAccount,
        credit: direction === 'in' ? potAccount : main,
        amountCents: input.amountCents,
        concept: pot.name,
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
    await this.ctx.db.transaction(async (tx) => {
      const pot = await this.locked(tx, ownerId, potId);
      const balanceCents = await this.ledger.balance(potId, tx);
      if (balanceCents > 0) {
        await this.ledger.post(tx, {
          kind: 'hucha',
          initiatorId: ownerId,
          // Una hucha se cierra una sola vez: su identificador sirve de clave de la operación.
          idempotencyKey: potId,
          debit: potAccount,
          credit: main,
          amountCents: balanceCents,
          concept: pot.name,
        });
      }
      await tx.update(pots).set({ closedAt: this.ctx.clock.now() }).where(eq(pots.id, potId));
    });
  }

  /** Baja de la cuenta de LUMEN: las huchas se cierran y pierden su nombre. */
  /** Lo que hay guardado entre todas las huchas abiertas. */
  async savedCents(ownerId: string): Promise<number> {
    const balances = await Promise.all(
      (await this.open(ownerId)).map((row) => this.ledger.balance(row.id)),
    );
    return balances.reduce((sum, cents) => sum + cents, 0);
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(pots)
      .set({ closedAt: sql`coalesce(${pots.closedAt}, ${this.ctx.clock.now()})`, name: '' })
      .where(eq(pots.ownerId, ownerId));
  }
}
