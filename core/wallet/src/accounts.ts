import {
  LumenError,
  type BankAccount,
  type BankAccountOpen,
  type BankStatus,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { WalletContext, WalletTx } from './context';
import type { AccountRow, Ledger } from './ledger';
import { accounts, type SystemAccount } from './schema';

const WEEK_MS = 7 * 24 * 3600_000;

/** Cuentas de pago (BAN-01): una por persona, abierta tras verificar la identidad. */
export class AccountService {
  private readonly systems = new Map<SystemAccount, AccountRow>();

  constructor(
    private readonly ctx: WalletContext,
    private readonly ledger: Ledger,
  ) {}

  /** La cuenta abierta de una persona, si la tiene. */
  async find(ownerId: string): Promise<AccountRow | null> {
    const [row] = await this.byOwners([ownerId]);
    return row ?? null;
  }

  /** La cuenta de una persona, también si ya la cerró: para el dinero que vuelve. */
  async everOf(ownerId: string): Promise<AccountRow> {
    const [row] = await this.ctx.db.select().from(accounts).where(eq(accounts.ownerId, ownerId));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  async byOwners(ownerIds: string[]): Promise<AccountRow[]> {
    if (!ownerIds.length) return [];
    return this.ctx.db
      .select()
      .from(accounts)
      .where(and(inArray(accounts.ownerId, ownerIds), isNull(accounts.closedAt)));
  }

  /** La cuenta de quien opera; sin cuenta no hay nada que ver ni que mover. */
  async require(ownerId: string): Promise<AccountRow> {
    const row = await this.find(ownerId);
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /**
   * Bloquea la cuenta abierta de una persona hasta que acabe la transacción. Con ella bloqueada se
   * cuentan sus tarjetas, huchas o pagos programados sin que otra petición añada uno a la vez.
   */
  async lock(tx: WalletTx, ownerId: string): Promise<AccountRow> {
    const [row] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.ownerId, ownerId), isNull(accounts.closedAt)))
      .for('no key update');
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /**
   * Bloquea las cuentas de varias personas a la vez, en el mismo orden que el libro: así pedir dinero
   * y pagarlo a la vez no se esperan la una a la otra.
   */
  async lockAll(tx: WalletTx, ownerIds: string[]): Promise<void> {
    const rows = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(inArray(accounts.ownerId, ownerIds), isNull(accounts.closedAt)))
      .orderBy(asc(accounts.id))
      .for('no key update');
    if (rows.length !== new Set(ownerIds).size) throw new LumenError('NOT_FOUND');
  }

  /** La cuenta de LUMEN con ese IBAN, también si ya está cerrada; `null` si es de otro banco. */
  async byIban(iban: string): Promise<AccountRow | null> {
    const [row] = await this.ctx.db.select().from(accounts).where(eq(accounts.iban, iban));
    return row ?? null;
  }

  /**
   * La cuenta de quien va a pagar a alguien o a meter dinero. La verificación de edad y las medidas de
   * moderación se miran cada vez (NUC-06): sin una o con otra no se paga ni se recarga desde ningún
   * pilar. Lo que ya es suyo (liquidaciones, nóminas, devoluciones) le sigue llegando y se lo puede
   * llevar a otro banco (EST3-03).
   */
  async requireVerified(ownerId: string): Promise<AccountRow> {
    const [row, [profile]] = await Promise.all([
      this.require(ownerId),
      this.ctx.identity.profiles([ownerId]),
    ]);
    if (!profile?.verified) throw new LumenError('FORBIDDEN');
    return row;
  }

  /**
   * La cuenta de quien paga algo que ya debe por un trabajo hecho. Una medida no le quita la deuda, y
   * quien lo cobra no tiene culpa: solo se le pide la verificación.
   */
  async requireDebtor(ownerId: string): Promise<AccountRow> {
    const [row, { verified }] = await Promise.all([
      this.require(ownerId),
      this.ctx.identity.standing(ownerId),
    ]);
    if (!verified) throw new LumenError('FORBIDDEN');
    return row;
  }

  /** Una cuenta del sistema, que se crea la primera vez que hace falta. */
  async system(name: SystemAccount): Promise<AccountRow> {
    // Una cuenta del sistema no cambia: se busca una vez, no en cada operación de dinero.
    const known = this.systems.get(name);
    if (known) return known;
    await this.ctx.db
      .insert(accounts)
      .values({
        id: uuidv7(),
        system: name,
        providerRef: `sandbox:${name}`,
        openedAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing();
    const [row] = await this.ctx.db.select().from(accounts).where(eq(accounts.system, name));
    this.systems.set(name, row!);
    return row!;
  }

  /** El resto del mundo: la contrapartida de recargas y retiradas. */
  exterior(): Promise<AccountRow> {
    return this.system('exterior');
  }

  /** La cuenta de una persona junto a la del exterior: las dos puntas de lo que entra o sale del banco. */
  async withExterior(ownerId: string): Promise<{ account: AccountRow; exterior: AccountRow }> {
    const [account, exterior] = await Promise.all([this.require(ownerId), this.exterior()]);
    return { account, exterior };
  }

  async status(ownerId: string): Promise<BankStatus> {
    const [row, { verified, restricted }] = await Promise.all([
      this.find(ownerId),
      this.ctx.identity.standing(ownerId),
    ]);
    return {
      account: row ? await this.view(row) : null,
      verified,
      ...(restricted ? { restricted: true as const } : {}),
      sandbox: this.ctx.bank.sandbox,
    };
  }

  /** Abre la cuenta en la entidad socia. Exige identidad verificada, que incluye la edad (NUC-06). */
  async open(ownerId: string, input: BankAccountOpen): Promise<BankAccount> {
    const [profile] = await this.ctx.identity.profiles([ownerId]);
    if (!profile?.verified) throw new LumenError('FORBIDDEN');
    if (await this.find(ownerId)) throw new LumenError('CONFLICT');
    const { accountRef, iban } = await this.ctx.bank.openAccount(ownerId);
    const [row] = await this.ctx.db
      .insert(accounts)
      .values({
        id: uuidv7(),
        ownerId,
        iban,
        providerRef: accountRef,
        address: input.address,
        employment: input.employment,
        openedAt: this.ctx.clock.now(),
      })
      // Quien se dio de baja y sigue en LUMEN (la baja se cortó a medias) vuelve a abrir la suya.
      .onConflictDoUpdate({
        target: accounts.ownerId,
        set: {
          closedAt: null,
          address: input.address,
          employment: input.employment,
          openedAt: this.ctx.clock.now(),
        },
        setWhere: isNotNull(accounts.closedAt),
      })
      .returning();
    // Dos altas a la vez: gana la primera y la segunda se entera.
    if (!row) throw new LumenError('CONFLICT');
    return this.view(row);
  }

  /** Fila de cualquier cuenta del libro por su identificador (huchas incluidas). */
  async byId(id: string): Promise<AccountRow | null> {
    const [row] = await this.ctx.db.select().from(accounts).where(eq(accounts.id, id));
    return row ?? null;
  }

  async view(row: AccountRow): Promise<BankAccount> {
    const weekAgo = new Date(this.ctx.clock.now().getTime() - WEEK_MS);
    const [balanceCents, weekDeltaCents] = await Promise.all([
      this.ledger.balance(row.id),
      this.ledger.balance(row.id, this.ctx.db, weekAgo),
    ]);
    return {
      iban: row.iban!,
      balanceCents,
      weekDeltaCents,
      openedAt: row.openedAt.toISOString(),
    };
  }
}
