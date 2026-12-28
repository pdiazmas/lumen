import {
  EXTERIOR_WAIT_DAYS,
  LumenError,
  nextWorkday,
  type Beneficiary,
  type Movement,
  type MovementDetails,
  type SepaTransferCreate,
  type TransferCheck,
  type TransferCheckResult,
} from '@lumen/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import { dayOf } from './calendar';
import type { WalletContext, WalletTx } from './context';
import type { AccountRow, Ledger } from './ledger';
import type { MovementService } from './movements';
import { isSameName } from './names';
import { accounts, sepaTransfers, transfers } from './schema';

const BENEFICIARIES_SHOWN = 10;
const DAY_MS = 86_400_000;
/** Transferencias recientes que se miran para sacar los beneficiarios. */
const RECENT_WINDOW = 50;

/**
 * Transferencias a un IBAN (BAN-10). Si el IBAN es de otra cuenta de LUMEN el dinero entra en ella;
 * si no, sale al exterior por la entidad socia (en desarrollo, el banco simulado).
 */
export class SepaService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  /**
   * Llevarse el dinero a otro banco se puede siempre, también con una medida de moderación o sin la
   * identidad verificada (EST3-03): lo que esas dos cosas impiden es pagar a alguien de LUMEN. Hay dos
   * excepciones: una cuenta cerrada por estafa espera a soporte, y quien tiene una medida deja en ella
   * lo que debe a quien ya ha trabajado para su empresa.
   */
  async send(ownerId: string, input: SepaTransferCreate): Promise<Movement> {
    const from = await this.accounts.require(ownerId);
    // A la propia cuenta no hay nada que transferir.
    if (from.iban === input.iban) throw new LumenError('VALIDATION_FAILED');
    // Un reintento de lo ya enviado no vuelve a pasar las reglas del destino: el dinero ya salió.
    const repeated = await this.ledger.find(ownerId, input.idempotencyKey);
    const to = repeated
      ? ((await this.accounts.byIban(input.iban)) ?? (await this.accounts.exterior()))
      : await this.destination(from, input.iban);
    const reservedCents = repeated ? 0 : await this.reserved(ownerId);
    const row = await this.ledger.run(async (tx) => {
      const transfer = await this.ledger.post(tx, {
        kind: 'transferencia',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: from,
        credit: to,
        amountCents: input.amountCents,
        // El nombre del beneficiario se puede borrar con la cuenta; el libro, no: vive en su tabla.
        concept: '',
        iban: to.system ? input.iban : undefined,
      });
      const { iban, beneficiary, concept, instant } = input;
      const details = { iban, beneficiary, concept, instant };
      const [added] = await tx
        .insert(sepaTransfers)
        .values({ transferId: transfer.id, ownerId, ...details })
        .onConflictDoNothing()
        .returning();
      if (!added) await this.assertSame(tx, transfer.id, details);
      // Con la cuenta ya bloqueada por el asiento: dos envíos a la vez no sacan lo reservado.
      if (reservedCents && (await this.ledger.balance(from.id, tx)) < reservedCents)
        throw new LumenError('WAGES_OWED');
      return transfer;
    });
    const [movement] = await this.movements.hydrate(from, [row]);
    return movement!;
  }

  /** Lo que tiene que quedar en la cuenta de quien saca su dinero con una medida. */
  private async reserved(ownerId: string): Promise<number> {
    const { restricted, fundsHeld } = await this.ctx.identity.standing(ownerId);
    if (fundsHeld) throw new LumenError('FUNDS_HELD');
    return restricted ? ((await this.ctx.owedWages?.(ownerId)) ?? 0) : 0;
  }

  /** La cuenta de LUMEN de ese IBAN, con las reglas de cualquier pago a una persona, o el exterior. */
  private async destination(from: AccountRow, iban: string): Promise<AccountRow> {
    const inside = await this.accounts.byIban(iban);
    if (!inside) {
      this.assertSeasoned(from.openedAt);
      return this.accounts.exterior();
    }
    const [[owner], blocked] = await Promise.all([
      this.ctx.identity.profiles([inside.ownerId!]),
      this.ctx.identity.isBlockedBetween(from.ownerId!, inside.ownerId!),
      this.accounts.requireVerified(from.ownerId!),
    ]);
    if (inside.closedAt || !owner || blocked) {
      // Como a cualquier otro IBAN: si no, el error diría que es de alguien de LUMEN.
      this.assertSeasoned(from.openedAt);
      throw new LumenError('NOT_FOUND');
    }
    return inside;
  }

  /** La misma clave con otro IBAN, beneficiario o concepto no es un reintento. */
  private async assertSame(
    tx: WalletTx,
    transferId: string,
    details: Pick<SepaTransferCreate, 'iban' | 'beneficiary' | 'concept' | 'instant'>,
  ): Promise<void> {
    const [row] = await tx
      .select()
      .from(sepaTransfers)
      .where(eq(sepaTransfers.transferId, transferId));
    const same =
      row?.iban === details.iban &&
      row.beneficiary === details.beneficiary &&
      row.concept === details.concept &&
      row.instant === details.instant;
    if (!same) throw new LumenError('CONFLICT');
  }

  /** Desde cuándo puede una cuenta transferir a otros bancos (SEG-72). */
  private seasonedAt(openedAt: Date): Date {
    const days = this.ctx.exteriorWaitDays ?? EXTERIOR_WAIT_DAYS;
    return new Date(openedAt.getTime() + days * DAY_MS);
  }

  private assertSeasoned(openedAt: Date): void {
    if (this.ctx.clock.now() < this.seasonedAt(openedAt)) throw new LumenError('TRANSFER_WAIT');
  }

  /**
   * Antes de enviar: si el nombre es el del titular y desde qué día se puede transferir a ese banco.
   * De una cuenta que no es de LUMEN, o a la que no se puede pagar, no se sabe el titular. Nunca
   * se dice el nombre de verdad.
   */
  async check(ownerId: string, { iban, beneficiary }: TransferCheck): Promise<TransferCheckResult> {
    const from = await this.accounts.require(ownerId);
    const inside = await this.accounts.byIban(iban);
    const seasoned = this.seasonedAt(from.openedAt);
    const outside: TransferCheckResult = {
      name: 'sin-comprobar',
      availableOn: this.ctx.clock.now() < seasoned ? dayOf(seasoned) : null,
    };
    if (!inside) return outside;
    const [[owner], blocked] = await Promise.all([
      this.ctx.identity.profiles([inside.ownerId!]),
      this.ctx.identity.isBlockedBetween(ownerId, inside.ownerId!),
    ]);
    if (inside.closedAt || !owner || blocked) return outside;
    // Un @usuario solo no dice cómo se llama: ni que se parezca ni que no significa nada.
    if (!owner.displayName) return { name: 'sin-comprobar', availableOn: null };
    const same = isSameName(owner.displayName, beneficiary);
    return { name: same ? 'coincide' : 'no-coincide', availableOn: null };
  }

  /** Lo que se envió con un movimiento propio; `null` si no es una transferencia suya. */
  async detailsOf(ownerId: string, movementId: string): Promise<MovementDetails['transfer']> {
    const [row] = await this.ctx.db
      .select({ sent: sepaTransfers, at: transfers.createdAt, system: accounts.system })
      .from(sepaTransfers)
      .innerJoin(transfers, eq(transfers.id, sepaTransfers.transferId))
      .innerJoin(accounts, eq(accounts.id, transfers.creditAccountId))
      .where(and(eq(sepaTransfers.transferId, movementId), eq(sepaTransfers.ownerId, ownerId)));
    if (!row) return null;
    const { iban, concept, instant } = row.sent;
    const arrival = nextWorkday(dayOf(row.at));
    const pending = !instant && !!row.system && arrival > dayOf(this.ctx.clock.now());
    return { iban, concept, instant, arrivesOn: pending ? arrival : null };
  }

  /** A quién se ha transferido últimamente, sin repetir IBAN. */
  async beneficiaries(ownerId: string): Promise<Beneficiary[]> {
    const rows = await this.ctx.db
      .select({ iban: sepaTransfers.iban, name: sepaTransfers.beneficiary })
      .from(sepaTransfers)
      .where(eq(sepaTransfers.ownerId, ownerId))
      .orderBy(desc(sepaTransfers.transferId))
      .limit(RECENT_WINDOW);
    const latest = new Map<string, Beneficiary>();
    for (const row of rows) if (!latest.has(row.iban)) latest.set(row.iban, row);
    return [...latest.values()].slice(0, BENEFICIARIES_SHOWN);
  }

  /** Baja de la cuenta: los beneficiarios dejan de estar ligados a la persona. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(sepaTransfers)
      .set({ iban: '', beneficiary: '', concept: '' })
      .where(eq(sepaTransfers.ownerId, ownerId));
  }
}
