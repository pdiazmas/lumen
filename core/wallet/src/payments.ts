import {
  LumenError,
  MONEY_MAX_CENTS,
  type Movement,
  type Payee,
  type Payees,
  type PaymentCreate,
  type TopupCreate,
} from '@lumen/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletTx } from './context';
import type { AccountRow, Ledger } from './ledger';
import type { MovementService } from './movements';
import { accounts, transfers } from './schema';

const RECENT_PAYEES = 8;
/** Asientos recientes que se miran para sacar a quién se ha pagado. */
const RECENT_WINDOW = 50;

/** Cómo consta un pago que no sale de la pantalla de enviar. */
export interface PaymentOptions {
  kind?: 'pago' | 'nomina';
  /** De qué sale (ver `transfers.origin`): la petición, el evento o el pago programado. */
  origin?: string;
}

/** Recargas y pagos entre personas (BAN-09, BAN-11). */
export class PaymentService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  /** Recarga simulada: el dinero entra desde fuera sin cobrar nada a nadie. */
  async topup(ownerId: string, input: TopupCreate): Promise<Movement> {
    const done = await this.ledger.find(ownerId, input.idempotencyKey);
    const [account, exterior] = await Promise.all([
      done ? this.accounts.require(ownerId) : this.accounts.requireVerified(ownerId),
      this.accounts.exterior(),
    ]);
    const row = await this.ledger.run((tx) =>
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

  /**
   * Las dos cuentas de un pago entre personas; no se paga a uno mismo ni a quien hay bloqueo. Una
   * nómina sí se paga aunque haya bloqueo o una medida: es dinero que ya se debe.
   */
  async parties(
    payerId: string,
    payeeId: string,
    kind?: PaymentOptions['kind'],
  ): Promise<{ from: AccountRow; to: AccountRow }> {
    if (payerId === payeeId) throw new LumenError('VALIDATION_FAILED');
    const [from, to, open, blocked] = await Promise.all([
      this.accounts.requireVerified(payerId),
      this.accounts.find(payeeId),
      kind === 'nomina' || this.ctx.identity.isOpen(payeeId),
      kind === 'nomina' ? false : this.ctx.identity.isBlockedBetween(payerId, payeeId),
    ]);
    // Con bloqueo, sin cuenta o cerrada por moderación, la otra persona no existe para quien paga:
    // quien la tiene cerrada no podría ni devolverlo (MED-02).
    if (!to || !open || blocked) throw new LumenError('NOT_FOUND');
    return { from, to };
  }

  /**
   * Las mismas reglas al pedir dinero, con los papeles cambiados: paga la otra persona. Si ella no
   * puede pagar, a quien pide se le dice que no existe: el motivo (una medida, su identidad) es suyo.
   */
  async assertCanAsk(ownerId: string, payerId: string): Promise<void> {
    await this.accounts.requireVerified(ownerId);
    await this.parties(payerId, ownerId).catch((error: unknown) => {
      const hidden = error instanceof LumenError && error.code === 'FORBIDDEN';
      throw hidden ? new LumenError('NOT_FOUND') : error;
    });
  }

  /**
   * Las cuentas de un pago que ya se hizo con esa clave. Un reintento no vuelve a pasar las reglas:
   * aunque entre medias haya habido un bloqueo o una baja, el dinero ya salió y hay que decirlo.
   */
  private async doneParties(payerId: string, { to: payeeId, idempotencyKey }: PaymentCreate) {
    if (!(await this.ledger.find(payerId, idempotencyKey))) return null;
    const [from, to] = await Promise.all([
      this.accounts.require(payerId),
      this.accounts.everOf(payeeId),
    ]);
    return { from, to };
  }

  /** Asiento de un pago entre personas, dentro de la transacción de quien llama. */
  transfer(
    tx: WalletTx,
    payment: Omit<PaymentCreate, 'to'>,
    from: AccountRow,
    to: AccountRow,
    { kind = 'pago', origin }: PaymentOptions = {},
  ) {
    return this.ledger.post(tx, {
      kind,
      initiatorId: from.ownerId!,
      idempotencyKey: payment.idempotencyKey,
      debit: from,
      credit: to,
      amountCents: payment.amountCents,
      concept: payment.concept,
      origin,
    });
  }

  async pay(ownerId: string, input: PaymentCreate, options?: PaymentOptions): Promise<Movement> {
    const { from, to } =
      (await this.doneParties(ownerId, input)) ??
      (await this.parties(ownerId, input.to, options?.kind));
    const row = await this.ledger.run((tx) => this.transfer(tx, input, from, to, options));
    const [movement] = await this.movements.hydrate(from, [row]);
    return movement!;
  }

  /** Nómina o pago de un turno de Trabajo (BAN-18): un pago entre personas que consta como tal. */
  async payroll(employerId: string, input: PaymentCreate, origin: string): Promise<Movement> {
    if (input.amountCents > MONEY_MAX_CENTS) throw new LumenError('VALIDATION_FAILED');
    return this.pay(employerId, input, { kind: 'nomina', origin });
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
