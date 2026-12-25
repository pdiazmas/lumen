import { LumenError } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { AccountService } from './accounts';
import { CardService } from './cards';
import { CashbackService } from './cashback';
import { DirectDebitService } from './debits';
import { MovementDetailService } from './details';
import { DisputeService } from './disputes';
import { FraudGuard } from './fraud';
import { InsightService } from './insights';
import { walletCenterSource, walletSecuritySource } from './center';
import type { WalletContext } from './context';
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
export type { MerchantOrigin } from './merchants';
export { SandboxBank, sandboxCardSecrets, sandboxIban } from './sandbox';
export * as walletSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `wallet`. */
export const WALLET_MIGRATIONS = `${__dirname}/../drizzle`;

/**
 * Cartera del Núcleo (BAN): cuentas, libro contable y pagos. Todo el dinero pasa por aquí; los
 * pilares solo usan estas operaciones (AGENTS.md, regla 7 de Banco).
 */
export function createWallet(ctx: WalletContext) {
  const fraud = new FraudGuard(ctx);
  const ledger = new Ledger(ctx, fraud);
  const accounts = new AccountService(ctx, ledger);
  const movements = new MovementService(ctx, accounts);
  const debits = new DirectDebitService(ctx, accounts, ledger, movements);
  const payments = new PaymentService(ctx, accounts, ledger, movements);
  const requests = new RequestService(ctx, accounts, ledger, payments, movements);
  const pots = new PotService(ctx, accounts, ledger);
  const merchantBlocks = new MerchantBlockService(ctx, accounts);
  const cards = new CardService(ctx, accounts, ledger, movements, merchantBlocks, fraud);
  const sepa = new SepaService(ctx, accounts, ledger, movements);
  const splits = new SplitService(ctx, accounts, ledger, payments, requests);
  const insights = new InsightService(ctx, accounts, movements);
  const scheduled = new ScheduledPaymentService(ctx, accounts, ledger, fraud, payments);
  const disputes = new DisputeService(ctx, accounts);
  const cashback = new CashbackService(ctx, accounts, ledger, movements);
  return {
    ctx,
    ledger,
    accounts,
    movements,
    details: new MovementDetailService(accounts, movements, sepa, disputes, merchantBlocks, debits),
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
    cashback,
    /** Lo único que los demás pilares pueden usar de la Cartera: cobrar y devolver (BAN-38). */
    merchants: new MerchantService(accounts, ledger, movements),
    center: walletCenterSource(ctx, accounts, movements, requests, scheduled, cards, insights),
    securityCenter: walletSecuritySource(fraud),

    /** Bloqueo global entre dos cuentas (NUC-19): se retira lo que tuvieran pendiente. */
    onBlocked: (a: string, b: string) => requests.cancelBetween(a, b),

    /** Copia de los datos de Banco de una cuenta (NUC-13): todo lo que la Cartera guarda de ella. */
    async exportAccount(accountId: string) {
      const row = await accounts.find(accountId);
      if (!row) return null;
      return {
        account: {
          ...(await accounts.view(row)),
          address: row.address,
          employment: row.employment,
        },
        movements: await movements.all(accountId),
        transfers: await sepa.exportAll(accountId),
        requests: await requests.all(accountId),
        splits: await splits.list(accountId),
        scheduled: await scheduled.list(accountId),
        pots: (await pots.list(accountId)).pots,
        closedPots: await pots.closed(accountId),
        cards: (await cards.list(accountId)).cards,
        cardDeclines: await cards.exportDeclines(accountId),
        cardShipping: await cards.shipping(accountId),
        blockedMerchants: await merchantBlocks.list(accountId),
        directDebits: await debits.list(accountId),
        disputes: await disputes.exportAll(accountId),
        cashback: await cashback.summary(accountId),
        monthlyBudgetCents: await insights.budget(accountId),
        security: await fraud.state(accountId),
      };
    },

    /**
     * Baja de la cuenta de LUMEN (NUC-14). La cuenta de pago se cierra y pierde los datos
     * personales; los asientos se conservan, sin nombre, el tiempo que obliga la normativa de
     * prevención del blanqueo (docs/RETENCION.md).
     */
    async purgeAccount(accountId: string): Promise<void> {
      if (await accounts.find(accountId)) {
        await ctx.db.transaction(async (tx) => {
          // Con la cuenta bloqueada no entra ni sale dinero entre que se mira el saldo y se cierra.
          const account = await accounts.lock(tx, accountId);
          // Con dinero en la cuenta o en una hucha no hay baja: cerrarla lo dejaría sin dueño
          // (EST-45). Regla elegida el 24-12: saldo cero. Si se cambia, es aquí.
          const balanceCents = await ledger.balance(account.id, tx);
          const savedCents = await pots.savedCents(accountId, tx);
          if (balanceCents !== 0 || savedCents !== 0) throw new LumenError('BALANCE_REMAINING');
          await tx
            .update(accountsTable)
            .set({ closedAt: ctx.clock.now(), address: null, employment: null })
            .where(eq(accountsTable.id, account.id));
        });
      }
      await requests.purge(accountId);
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
    },
  };
}

export type Wallet = ReturnType<typeof createWallet>;
