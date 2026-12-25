import {
  LumenError,
  type Movement,
  type MovementKind,
  type MovementPage,
  type MovementQuery,
} from '@lumen/contracts';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  not,
  or,
  sql,
  type Column,
  type SQL,
} from 'drizzle-orm';
import type { AccountService } from './accounts';
import { idFrom } from './calendar';
import type { WalletContext } from './context';
import type { AccountRow, TransferRow } from './ledger';
import { nameKey } from './names';
import { accounts, pots, sepaTransfers, transfers } from './schema';

export const PAGE_SIZE = 30;
/** De cuántos en cuántos se leen para la copia de datos. */
const EXPORT_PAGE_SIZE = 1000;

/** Referencia legible de un movimiento, estable y sin datos de nadie. */
const referenceOf = (id: string) => `LUM-${id.slice(-8).toUpperCase()}`;

/** Letras con acento y la que les toca sin él, para buscar igual con acentos o sin ellos. */
const ACCENTS = ['áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'] as const;

/** El texto lleva lo buscado (`key`, ya sin mayúsculas ni acentos) en cualquier sitio. */
const contains = (text: Column, key: string) =>
  sql`position(${key} in translate(lower(${text}), ${ACCENTS[0]}, ${ACCENTS[1]})) > 0`;

/** Movimientos de una cuenta (BAN-02): cada asiento visto desde uno de sus dos lados. */
export class MovementService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
  ) {}

  /** Transferir un céntimo a un IBAN no puede decir de quién es: solo se ve el nombre que se tecleó. */
  private hidesOwner(account: AccountRow, row: TransferRow): boolean {
    return row.kind === 'transferencia' && row.debitAccountId === account.id;
  }

  /**
   * Los asientos que llevan lo buscado en lo que esta cuenta ve de ellos: el concepto, la hucha, el
   * beneficiario de lo que ella envió o la otra persona. Lo que no se le enseña (a quién iba una
   * transferencia que recibe, de quién es el IBAN al que envía) tampoco se puede buscar.
   */
  private async matching(account: AccountRow, key: string): Promise<SQL | undefined> {
    const { db, identity } = this.ctx;
    const outgoing = eq(transfers.debitAccountId, account.id);
    const other = sql`case when ${outgoing} then ${transfers.creditAccountId} else ${transfers.debitAccountId} end`;
    const known = await db
      .selectDistinct({ id: accounts.id, ownerId: accounts.ownerId })
      .from(transfers)
      .innerJoin(accounts, sql`${accounts.id} = ${other}`)
      .where(
        and(
          or(outgoing, eq(transfers.creditAccountId, account.id)),
          sql`${accounts.ownerId} is not null`,
        ),
      );
    const people = await identity.profiles(known.map((a) => a.ownerId!));
    const found = new Set(
      people
        .filter((p) => [p.username, p.displayName ?? ''].some((n) => nameKey(n).includes(key)))
        .map((p) => p.accountId),
    );
    const theirs = known.filter((a) => found.has(a.ownerId!)).map((a) => a.id);
    const isTransfer = eq(transfers.kind, 'transferencia');
    const inDetails = db
      .select({ id: sepaTransfers.transferId })
      .from(sepaTransfers)
      .where(
        and(
          eq(sepaTransfers.transferId, transfers.id),
          or(
            contains(sepaTransfers.concept, key),
            and(outgoing, contains(sepaTransfers.beneficiary, key)),
          ),
        ),
      );
    const inPots = db
      .select({ id: pots.id })
      .from(pots)
      .where(and(eq(pots.ownerId, account.ownerId!), contains(pots.name, key)));
    return or(
      and(or(not(isTransfer), outgoing), contains(transfers.concept, key)),
      and(isTransfer, sql`exists ${inDetails}`),
      inArray(transfers.debitAccountId, inPots),
      inArray(transfers.creditAccountId, inPots),
      theirs.length ? and(not(and(isTransfer, outgoing)!), inArray(other, theirs)) : undefined,
    );
  }

  /** Del más reciente al más antiguo. Los identificadores son UUID v7: ordenan por fecha. */
  async list(ownerId: string, query: MovementQuery): Promise<MovementPage> {
    return this.page(await this.accounts.require(ownerId), query, PAGE_SIZE);
  }

  private async page(
    account: AccountRow,
    query: MovementQuery,
    size: number,
  ): Promise<MovementPage> {
    const outgoing = eq(transfers.debitAccountId, account.id);
    const incoming = eq(transfers.creditAccountId, account.id);
    // Apartar dinero en una hucha propia no es ni un gasto ni un ingreso.
    const notSaving = ne(transfers.kind, 'hucha');
    const { sides, only } = {
      todo: { sides: [outgoing, incoming], only: undefined },
      gastos: { sides: [outgoing], only: notSaving },
      ingresos: { sides: [incoming], only: notSaving },
      personas: { sides: [outgoing, incoming], only: eq(transfers.kind, 'pago') },
    }[query.filter];
    const key = nameKey(query.q ?? '');
    const found = key ? await this.matching(account, key) : undefined;
    // Lo que sale y lo que entra, por separado: cada lado va por su índice y nunca se recorre el
    // libro de los demás, tampoco al buscar algo que no está.
    const read = await Promise.all(
      sides.map((side) =>
        this.ctx.db
          .select()
          .from(transfers)
          .where(and(side, only, found, query.cursor ? lt(transfers.id, query.cursor) : undefined))
          .orderBy(desc(transfers.id))
          .limit(size + 1),
      ),
    );
    const rows = read.flat().sort((a, b) => (a.id < b.id ? 1 : -1));
    const page = rows.slice(0, size);
    return {
      movements: await this.hydrate(account, page),
      next: rows.length > size ? page.at(-1)!.id : null,
    };
  }

  /** Todos los movimientos de una cuenta, para la copia de sus datos (NUC-13). */
  async all(ownerId: string): Promise<Movement[]> {
    const account = await this.accounts.require(ownerId);
    const history: Movement[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.page(account, { filter: 'todo', cursor }, EXPORT_PAGE_SIZE);
      history.push(...page.movements);
      cursor = page.next ?? undefined;
    } while (cursor);
    return history;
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
          gte(transfers.id, idFrom(from)),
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

  /**
   * El texto de cada asiento, visto desde la cuenta `account`. Los nombres de beneficiarios y huchas
   * no van en el libro, que no se puede borrar: se leen de su tabla (los de antes de la migración
   * 0009 sí están en el asiento). Quien recibe una transferencia ve el concepto, no a quién iba.
   */
  private async conceptsOf(account: AccountRow, rows: TransferRow[]): Promise<Map<string, string>> {
    const idsOf = (kind: TransferRow['kind'], idOf: (row: TransferRow) => string[]) =>
      rows.filter((row) => row.kind === kind).flatMap(idOf);
    const sent = idsOf('transferencia', (row) => [row.id]);
    const saved = idsOf('hucha', (row) => [row.debitAccountId, row.creditAccountId]);
    const [details, names] = await Promise.all([
      sent.length
        ? this.ctx.db.select().from(sepaTransfers).where(inArray(sepaTransfers.transferId, sent))
        : [],
      saved.length ? this.ctx.db.select().from(pots).where(inArray(pots.id, saved)) : [],
    ]);
    const detailOf = new Map(details.map((detail) => [detail.transferId, detail]));
    const nameOf = new Map(names.map((pot) => [pot.id, pot.name]));
    return new Map(
      rows.map((row) => {
        if (row.kind === 'transferencia') {
          const detail = detailOf.get(row.id);
          const mine = row.debitAccountId === account.id;
          return [row.id, (mine ? detail?.beneficiary || row.concept : detail?.concept) ?? ''];
        }
        const pot = nameOf.get(row.debitAccountId) ?? nameOf.get(row.creditAccountId);
        return [row.id, pot || row.concept];
      }),
    );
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
    const [people, concepts] = await Promise.all([
      this.ctx.identity.profiles(others.flatMap((a) => a.ownerId ?? [])),
      this.conceptsOf(account, rows),
    ]);
    const profileOf = new Map(people.map((p) => [p.accountId, p]));
    return rows.map((row) => ({
      id: row.id,
      // Las comisiones van entre cuentas del sistema: nadie las ve como movimiento.
      kind: row.kind as MovementKind,
      amountCents: row.debitAccountId === account.id ? -row.amountCents : row.amountCents,
      counterparty: this.hidesOwner(account, row)
        ? null
        : (profileOf.get(ownerOf.get(otherAccount(row)) ?? '') ?? null),
      source: row.source,
      concept: concepts.get(row.id)!,
      reference: referenceOf(row.id),
      at: row.createdAt.toISOString(),
    }));
  }
}
