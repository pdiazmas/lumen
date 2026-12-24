import {
  LumenError,
  type Movement,
  type Payee,
  type Payees,
  type PaymentCreate,
  type TopupCreate,
} from '@lumen/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletTx } from './context';
import type { FraudGuard } from './fraud';
import type { AccountRow, Ledger } from './ledger';
import type { MovementService } from './movements';
import { accounts, transfers } from './schema';

const RECENT_PAYEES = 8;
/** Asientos recientes que se miran para sacar a quién se ha pagado. */
const RECENT_WINDOW = 50;

/** Recargas y pagos entre personas (BAN-09, BAN-11). */
export class PaymentService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
    private readonly fraud: FraudGuard,
  ) {}

  /** Recarga simulada: el dinero entra desde fuera sin cobrar nada a nadie. */
  async topup(ownerId: string, input: TopupCreate): Promise<Movement> {
    const [account, exterior] = await Promise.all([
      this.accounts.require(ownerId),
      this.accounts.exterior(),
    ]);
    const row = await this.ctx.db.transaction((tx) =>
      this.ledger.post(tx, {
        kind: 'recarga',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: exterior,
        credit: account,
        amountCents: input.amountCents,
        concept: '',
        source: input.source,
      }),
    );
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  /** Las dos cuentas de un pago entre personas; no se paga a uno mismo ni a quien hay bloqueo. */
  async parties(payerId: string, payeeId: string): Promise<{ from: AccountRow; to: AccountRow }> {
    if (payerId === payeeId) throw new LumenError('VALIDATION_FAILED');
    const [from, to, blocked] = await Promise.all([
      this.accounts.requireVerified(payerId),
      this.accounts.find(payeeId),
      this.ctx.identity.isBlockedBetween(payerId, payeeId),
    ]);
    // Con bloqueo o sin cuenta, la otra persona no existe para quien paga.
    if (!to || blocked) throw new LumenError('NOT_FOUND');
    return { from, to };
  }

  /** Asiento de un pago entre personas, dentro de la transacción de quien llama. */
  async transfer(
    tx: WalletTx,
    payment: PaymentCreate,
    from: AccountRow,
    to: AccountRow,
    kind: 'pago' | 'nomina' = 'pago',
  ) {
    return this.ledger.post(tx, {
      kind,
      initiatorId: from.ownerId!,
      idempotencyKey: payment.idempotencyKey,
      debit: from,
      credit: to,
      amountCents: payment.amountCents,
      concept: payment.concept,
    });
  }

  /** La nómina pagada con una clave, para quien necesita saber si llegó a pagarse. */
  async findPayroll(payerId: string, idempotencyKey: string): Promise<{ id: string } | null> {
    const row = await this.ledger.find(payerId, idempotencyKey);
    return row?.kind === 'nomina' ? { id: row.id } : null;
  }

  /** Regla de fraude y envíos parados, antes de cualquier pago nuevo a una persona. */
  screen(from: AccountRow, to: AccountRow): Promise<void> {
    return this.fraud.beforePayment(from, to);
  }

  async pay(ownerId: string, input: PaymentCreate, kind?: 'pago' | 'nomina'): Promise<Movement> {
    const { from, to } = await this.parties(ownerId, input.to);
    // Repetir una operación ya hecha no es un envío nuevo: no pasa por la regla de fraude.
    if (!(await this.ledger.find(ownerId, input.idempotencyKey))) await this.screen(from, to);
    const row = await this.ctx.db.transaction((tx) => this.transfer(tx, input, from, to, kind));
    const [movement] = await this.movements.hydrate(from, [row]);
    return movement!;
  }

  /** Nómina o pago de un turno de Trabajo (BAN-18): un pago entre personas que consta como tal. */
  payroll(employerId: string, input: PaymentCreate): Promise<Movement> {
    return this.pay(employerId, input, 'nomina');
  }

  /** Cuentas a las que ya se ha pagado, de la más reciente a la más antigua. */
  private async paidOwnerIds(account: AccountRow): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ ownerId: accounts.ownerId })
      .from(transfers)
      .innerJoin(accounts, eq(accounts.id, transfers.creditAccountId))
      .where(and(eq(transfers.debitAccountId, account.id), eq(transfers.kind, 'pago')))
      .orderBy(desc(transfers.id))
      .limit(RECENT_WINDOW);
    return [...new Set(rows.flatMap((r) => r.ownerId ?? []))];
  }

  /** A quién enviar o pedir: recientes y, si se busca, gente con cuenta abierta. */
  async payees(ownerId: string, query: string | undefined): Promise<Payees> {
    const account = await this.accounts.require(ownerId);
    const recentIds = (await this.paidOwnerIds(account)).slice(0, RECENT_PAYEES);
    const found = query ? await this.ctx.identity.search(ownerId, query) : [];
    const candidateIds = [...recentIds, ...found.map((p) => p.accountId)];
    const [recent, open, blocked] = await Promise.all([
      this.ctx.identity.profiles(recentIds),
      this.accounts.byOwners(candidateIds),
      Promise.all(recentIds.map((id) => this.ctx.identity.isBlockedBetween(ownerId, id))),
    ]);
    const withAccount = new Set(open.map((a) => a.ownerId));
    const hidden = new Set(recentIds.filter((_, i) => blocked[i]));
    return {
      recent: recent.filter((p) => withAccount.has(p.accountId) && !hidden.has(p.accountId)),
      results: found.filter((p) => withAccount.has(p.accountId)),
    };
  }

  async payee(ownerId: string, personId: string): Promise<Payee> {
    const { from } = await this.parties(ownerId, personId);
    const [[person], paid] = await Promise.all([
      this.ctx.identity.profiles([personId]),
      this.paidOwnerIds(from),
    ]);
    if (!person) throw new LumenError('NOT_FOUND');
    return { person, firstTime: !paid.includes(personId) };
  }
}
