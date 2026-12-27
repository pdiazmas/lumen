import {
  DEBIT_RETURN_DAYS,
  LumenError,
  type DirectDebitList,
  type Movement,
  type SimulatedDebit,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { Ledger, TransferRow } from './ledger';
import type { MovementService } from './movements';
import { nameKey } from './names';
import { mandates, transfers } from './schema';

const RETURN_MS = DEBIT_RETURN_DAYS * 24 * 3600_000;
const DEBITS_SHOWN = 50;

/**
 * Recibos domiciliados (BAN-39): ver quién puede pasar recibos, quitarle o devolverle el permiso y
 * devolver un recibo en plazo. El dinero sale al exterior y, si se devuelve, vuelve de allí.
 */
export class DirectDebitService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  async list(ownerId: string): Promise<DirectDebitList> {
    const account = await this.accounts.require(ownerId);
    const [permits, charges] = await Promise.all([
      this.ctx.db
        .select()
        .from(mandates)
        .where(eq(mandates.ownerId, ownerId))
        .orderBy(desc(mandates.id)),
      this.ctx.db
        .select()
        .from(transfers)
        .where(and(eq(transfers.kind, 'recibo'), eq(transfers.debitAccountId, account.id)))
        .orderBy(desc(transfers.id))
        .limit(DEBITS_SHOWN),
    ]);
    const returned = charges.length
      ? await this.ctx.db
          .select({ of: transfers.refundOf })
          .from(transfers)
          .where(
            inArray(
              transfers.refundOf,
              charges.map((charge) => charge.id),
            ),
          )
      : [];
    const returnedIds = new Set(returned.map((row) => row.of));
    return {
      mandates: permits.map((permit) => ({
        id: permit.id,
        creditor: permit.creditor,
        allowed: permit.allowed,
        since: permit.createdAt.toISOString(),
      })),
      debits: charges.map((charge) => {
        const wasReturned = returnedIds.has(charge.id);
        return {
          id: charge.id,
          creditor: charge.concept,
          amountCents: charge.amountCents,
          at: charge.createdAt.toISOString(),
          returned: wasReturned,
          returnable: !wasReturned && this.inTime(charge),
        };
      }),
    };
  }

  /**
   * Una empresa pasa un recibo. El primero deja constancia del permiso; con el permiso quitado no
   * se cobra. Repetir la clave devuelve el mismo recibo.
   */
  async collect(ownerId: string, input: SimulatedDebit): Promise<Movement> {
    const { account, exterior } = await this.accounts.withExterior(ownerId);
    const row = await this.ledger.run(async (tx) => {
      await this.accounts.lock(tx, ownerId);
      const permits = await tx.select().from(mandates).where(eq(mandates.ownerId, ownerId));
      // La misma empresa con el nombre escrito de otra forma no estrena permiso.
      const permit = permits.find((item) => nameKey(item.creditor) === nameKey(input.creditor));
      if (permit && !permit.allowed) throw new LumenError('FORBIDDEN');
      if (!permit) {
        await tx.insert(mandates).values({
          id: uuidv7(),
          ownerId,
          creditor: input.creditor,
          createdAt: this.ctx.clock.now(),
        });
      }
      return this.ledger.post(tx, {
        kind: 'recibo',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: account,
        credit: exterior,
        amountCents: input.amountCents,
        concept: input.creditor,
      });
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  /** Quitar o devolver el permiso a una empresa. Solo los permisos propios. */
  async setAllowed(ownerId: string, mandateId: string, allowed: boolean): Promise<void> {
    const changed = await this.ctx.db
      .update(mandates)
      .set({ allowed })
      .where(and(eq(mandates.id, mandateId), eq(mandates.ownerId, ownerId)))
      .returning({ id: mandates.id });
    if (!changed.length) throw new LumenError('NOT_FOUND');
  }

  private own(accountId: string, movementId: string) {
    return and(
      eq(transfers.id, movementId),
      eq(transfers.kind, 'recibo'),
      eq(transfers.debitAccountId, accountId),
    );
  }

  private inTime(charge: Pick<TransferRow, 'createdAt'>): boolean {
    return charge.createdAt.getTime() >= this.ctx.clock.now().getTime() - RETURN_MS;
  }

  /** Si un recibo propio ya se ha devuelto o aún se puede; `null` si no es un recibo suyo. */
  async stateOf(accountId: string, movementId: string) {
    const [charge] = await this.ctx.db
      .select()
      .from(transfers)
      .where(this.own(accountId, movementId));
    if (!charge) return null;
    const [refund] = await this.ctx.db
      .select({ id: transfers.id })
      .from(transfers)
      .where(eq(transfers.refundOf, charge.id));
    return { returned: !!refund, returnable: !refund && this.inTime(charge) };
  }

  /**
   * Devuelve un recibo propio entero, una sola vez y dentro del plazo. Pedirlo otra vez, con la
   * misma clave o con otra, da la devolución que ya se hizo.
   */
  async giveBack(ownerId: string, movementId: string, idempotencyKey: string): Promise<Movement> {
    const { account, exterior } = await this.accounts.withExterior(ownerId);
    const row = await this.ledger.run(async (tx) => {
      await this.accounts.lock(tx, ownerId);
      const [charge] = await tx.select().from(transfers).where(this.own(account.id, movementId));
      if (!charge) throw new LumenError('NOT_FOUND');
      const [returned] = await tx.select().from(transfers).where(eq(transfers.refundOf, charge.id));
      if (returned) return returned;
      if (!this.inTime(charge)) throw new LumenError('CONFLICT');
      return this.ledger.refund(tx, {
        chargeId: charge.id,
        kind: 'recibo',
        idempotencyKey,
        account,
        from: exterior,
      });
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(mandates).where(eq(mandates.ownerId, ownerId));
  }
}
