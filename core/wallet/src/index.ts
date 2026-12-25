import { LumenError } from '@lumen/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import { AccountService } from './accounts';
import { CardService } from './cards';
import { CashbackService } from './cashback';
import { DirectDebitService } from './debits';
import { DisputeService } from './disputes';
import { FraudGuard } from './fraud';
import { InsightService } from './insights';
import { walletCenterSource, walletSecuritySource } from './center';
import type { WalletContext } from './context';
import { exportWalletRows } from './export';
import { Ledger } from './ledger';
import { MerchantBlockService } from './merchant-blocks';
import { MerchantService } from './merchants';
import { MovementService } from './movements';
import { PaymentService } from './payments';
import { PotService } from './pots';
import { RequestService } from './requests';
import { ScheduledPaymentService } from './scheduled';
import { SepaService } from './sepa';
import { SplitService } from './splits';
import { SubscriptionService } from './subscriptions';
import { accounts as accountsTable } from './schema';

export * from './context';
export { WALLET_COPY } from './export';
export { isValidIban, SandboxBank, sandboxCardSecrets, sandboxIban } from './sandbox';
export * as walletSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `wallet`. */
export const WALLET_MIGRATIONS = `${__dirname}/../drizzle`;

/** Movimientos que entran en la copia de los datos de una cuenta (NUC-13). */
const EXPORT_PAGES_MAX = 100;

/**
 * Cartera del Núcleo (BAN): cuentas, libro contable y pagos. Todo el dinero pasa por aquí; los
 * pilares solo usan estas operaciones (AGENTS.md, regla 7 de Banco).
 */
export function createWallet(ctx: WalletContext) {
  const ledger = new Ledger(ctx);
  const accounts = new AccountService(ctx, ledger);
  const movements = new MovementService(ctx, accounts);
  const fraud = new FraudGuard(ctx);
  const debits = new DirectDebitService(ctx, accounts, ledger, movements);
  const payments = new PaymentService(ctx, accounts, ledger, movements, fraud);
  const requests = new RequestService(ctx, payments, movements);
  const pots = new PotService(ctx, accounts, ledger);
  const merchantBlocks = new MerchantBlockService(ctx, accounts);
  const cards = new CardService(ctx, accounts, ledger, movements, merchantBlocks);
  const sepa = new SepaService(ctx, accounts, ledger, movements, fraud);
  const splits = new SplitService(ctx, payments);
  const insights = new InsightService(ctx, accounts, movements);
  const scheduled = new ScheduledPaymentService(ctx, payments);
  const disputes = new DisputeService(ctx, accounts);
  return {
    ctx,
    ledger,
    accounts,
    movements,
    payments,
    requests,
    pots,
    cards,
    merchantBlocks,
    sepa,
    splits,
    insights,
    scheduled,
    disputes,
    fraud,
    debits,
    subscriptions: new SubscriptionService(ctx, accounts, merchantBlocks),
    cashback: new CashbackService(ctx, accounts, ledger, movements),
    /** Lo único que los demás pilares pueden usar de la Cartera: cobrar y devolver (BAN-38). */
    merchants: new MerchantService(ctx, accounts, ledger, movements),
    center: walletCenterSource(ctx, accounts, movements, requests),
    securityCenter: walletSecuritySource(fraud),

    /** Bloqueo global entre dos cuentas (NUC-19): se retira lo que tuvieran pendiente. */
    onBlocked: (a: string, b: string) => requests.cancelBetween(a, b),

    /** Copia de los datos de Banco de una cuenta (NUC-13): todo lo que guarda de la persona. */
    async exportAccount(accountId: string) {
      const row = await accounts.find(accountId);
      if (!row) return null;
      const history = [];
      let cursor: string | undefined;
      for (let page = 0; page < EXPORT_PAGES_MAX; page++) {
        const { movements: items, next } = await movements.list(accountId, {
          filter: 'todo',
          cursor,
        });
        history.push(...items);
        if (!next) break;
        cursor = next;
      }
      return {
        account: {
          ...(await accounts.view(row)),
          address: row.address,
          employment: row.employment,
        },
        movements: history,
        requests: (await requests.list(accountId)).requests,
        pots: (await pots.list(accountId)).pots,
        ...(await exportWalletRows(ctx, accountId)),
      };
    },

    /**
     * Baja de la cuenta de LUMEN (NUC-14). La cuenta de pago se cierra y pierde los datos
     * personales; los asientos se conservan, sin nombre, el tiempo que obliga la normativa de
     * prevención del blanqueo (docs/RETENCION.md).
     */
    async purgeAccount(accountId: string): Promise<void> {
      // Con dinero en la cuenta o en una hucha no hay baja: cerrarla lo dejaría sin dueño (EST-45).
      // Regla elegida el 24-12: saldo cero. Si se cambia por «enviar a un IBAN», es aquí.
      const account = await accounts.find(accountId);
      if (account) {
        const [balanceCents, savedCents] = await Promise.all([
          ledger.balance(account.id),
          pots.savedCents(accountId),
        ]);
        if (balanceCents !== 0 || savedCents !== 0) throw new LumenError('BALANCE_REMAINING');
      }
      await requests.cancelAll(accountId);
      await pots.purge(accountId);
      await cards.purge(accountId);
      await merchantBlocks.purge(accountId);
      await sepa.purge(accountId);
      await splits.purge(accountId);
      await insights.purge(accountId);
      await scheduled.purge(accountId);
      await disputes.purge(accountId);
      await fraud.purge(accountId);
      await debits.purge(accountId);
      await ctx.db
        .update(accountsTable)
        .set({ closedAt: ctx.clock.now(), address: null, employment: null })
        .where(and(eq(accountsTable.ownerId, accountId), isNull(accountsTable.closedAt)));
    },
  };
}

export type Wallet = ReturnType<typeof createWallet>;
