import {
  LumenError,
  type Movement,
  type MovementKind,
  type MovementPage,
  type MovementQuery,
} from '@lumen/contracts';
import { and, desc, eq, gte, inArray, lt, ne, or } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { AccountRow, TransferRow } from './ledger';
import { accounts, transfers } from './schema';

export const PAGE_SIZE = 30;

/** Referencia legible de un movimiento, estable y sin datos de nadie. */
const referenceOf = (id: string) => `LUM-${id.slice(-8).toUpperCase()}`;

/** Movimientos de una cuenta (BAN-02): cada asiento visto desde uno de sus dos lados. */
export class MovementService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
  ) {}

  /** Del más reciente al más antiguo. Los identificadores son UUID v7: ordenan por fecha. */
  async list(ownerId: string, query: MovementQuery): Promise<MovementPage> {
    const account = await this.accounts.require(ownerId);
    const outgoing = eq(transfers.debitAccountId, account.id);
    const incoming = eq(transfers.creditAccountId, account.id);
    // Apartar dinero en una hucha propia no es ni un gasto ni un ingreso.
    const notSaving = ne(transfers.kind, 'hucha');
    const mine = {
      todo: or(outgoing, incoming),
      gastos: and(outgoing, notSaving),
      ingresos: and(incoming, notSaving),
      personas: and(or(outgoing, incoming), eq(transfers.kind, 'pago')),
    }[query.filter];
    const rows = await this.ctx.db
      .select()
      .from(transfers)
      .where(and(mine, query.cursor ? lt(transfers.id, query.cursor) : undefined))
      .orderBy(desc(transfers.id))
      .limit(PAGE_SIZE + 1);
    const page = rows.slice(0, PAGE_SIZE);
    return {
      movements: await this.hydrate(account, page),
      next: rows.length > PAGE_SIZE ? page.at(-1)!.id : null,
    };
  }

  /** Los de unos tipos desde una fecha, para los avisos: sin huchas ni recargas, que no avisan. */
  async since(
    ownerId: string,
    from: Date,
    kinds: readonly MovementKind[],
    limit: number,
  ): Promise<Movement[]> {
    const account = await this.accounts.require(ownerId);
    const rows = await this.ctx.db
      .select()
      .from(transfers)
      .where(
        and(
          or(eq(transfers.debitAccountId, account.id), eq(transfers.creditAccountId, account.id)),
          inArray(transfers.kind, [...kinds]),
          gte(transfers.createdAt, from),
        ),
      )
      .orderBy(desc(transfers.id))
      .limit(limit);
    return this.hydrate(account, rows);
  }

  async get(ownerId: string, id: string): Promise<Movement> {
    const account = await this.accounts.require(ownerId);
    const [row] = await this.ctx.db.select().from(transfers).where(eq(transfers.id, id));
    // Un movimiento ajeno no existe para quien pregunta.
    if (!row || ![row.debitAccountId, row.creditAccountId].includes(account.id)) {
      throw new LumenError('NOT_FOUND');
    }
    const [movement] = await this.hydrate(account, [row]);
    return movement!;
  }

  /** Completa los asientos con la otra persona, vistos desde la cuenta `account`. */
  async hydrate(account: AccountRow, rows: TransferRow[]): Promise<Movement[]> {
    const otherAccount = (row: TransferRow) =>
      row.debitAccountId === account.id ? row.creditAccountId : row.debitAccountId;
    const others = rows.length
      ? await this.ctx.db
          .select({ id: accounts.id, ownerId: accounts.ownerId })
          .from(accounts)
          .where(inArray(accounts.id, [...new Set(rows.map(otherAccount))]))
      : [];
    const ownerOf = new Map(others.map((a) => [a.id, a.ownerId]));
    const people = await this.ctx.identity.profiles(others.flatMap((a) => a.ownerId ?? []));
    const profileOf = new Map(people.map((p) => [p.accountId, p]));
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      amountCents: row.debitAccountId === account.id ? -row.amountCents : row.amountCents,
      counterparty: profileOf.get(ownerOf.get(otherAccount(row)) ?? '') ?? null,
      source: row.source,
      concept: row.concept,
      reference: referenceOf(row.id),
      at: row.createdAt.toISOString(),
    }));
  }
}
