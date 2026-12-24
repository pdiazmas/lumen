import type { CenterSource, HomeItem, Movement, MovementKind, Notice } from '@lumen/contracts';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { FraudGuard } from './fraud';
import type { MovementService } from './movements';
import type { RequestService } from './requests';
import type { ScheduledPaymentService } from './scheduled';

const RECENT_MS = 7 * 24 * 3600_000;
const ACTORS_MAX = 3;
/** Los que caben en el centro: más no se enseñarían. */
const MOVEMENTS_MAX = 100;

/** Cargos que se avisan: lo que sale de la cuenta sin que la persona lo acabe de teclear aquí. */
const CHARGES: readonly MovementKind[] = ['tarjeta', 'compra', 'recibo'];
/** Ingresos que no vienen de un pago entre personas (esos llevan su propio aviso, con quién). */
const INCOMES: readonly MovementKind[] = [
  'nomina',
  'liquidacion',
  'reembolso',
  'cashback',
  'transferencia',
];

/**
 * Lo que la Cartera aporta al centro del Núcleo (BAN-34, TRV-02, TRV-04): cada cargo e ingreso de
 * la semana y las peticiones que esperan respuesta. El importe viaja en céntimos en `detail`; el
 * concepto y el comercio no salen de la Cartera.
 */
export function walletCenterSource(
  ctx: WalletContext,
  accounts: AccountService,
  movements: MovementService,
  requests: RequestService,
  scheduled: ScheduledPaymentService,
): CenterSource {
  return {
    topic: 'banco',

    async notices({ accountId }): Promise<Notice[]> {
      if (!(await accounts.find(accountId))) return [];
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const [latest, pending, failures] = await Promise.all([
        movements.since(accountId, since, ['pago', ...CHARGES, ...INCOMES], MOVEMENTS_MAX),
        requests.pendingFor(accountId),
        scheduled.failures(accountId, since),
      ]);
      const kindOf = (m: Movement): Notice['kind'] | null => {
        if (m.kind === 'pago') return m.amountCents > 0 && m.counterparty ? 'banco.payment' : null;
        if (m.amountCents < 0) return CHARGES.includes(m.kind) ? 'banco.charge' : null;
        return INCOMES.includes(m.kind) ? 'banco.income' : null;
      };
      const payments = latest.flatMap((m): Notice[] => {
        const kind = kindOf(m);
        if (!kind) return [];
        return [
          {
            id: `${kind}:${m.id}`,
            topic: 'banco',
            kind,
            actors: kind === 'banco.payment' ? [m.counterparty!] : [],
            others: 0,
            ref: m.id,
            detail: String(Math.abs(m.amountCents)),
            at: m.at,
          },
        ];
      });
      const asked: Notice[] = pending.map((r) => ({
        id: `banco.request:${r.id}`,
        topic: 'banco',
        kind: 'banco.request',
        actors: [r.person],
        others: 0,
        ref: r.id,
        detail: String(r.amountCents),
        at: r.at,
      }));
      const failed: Notice[] = failures.map(({ id, amountCents, failedAt }) => ({
        id: `banco.scheduledFailed:${id}:${failedAt.getTime()}`,
        topic: 'banco',
        kind: 'banco.scheduledFailed',
        actors: [],
        others: 0,
        ref: id,
        detail: String(amountCents),
        at: failedAt.toISOString(),
      }));
      return [...failed, ...payments, ...asked];
    },

    async homeItems({ accountId }): Promise<HomeItem[]> {
      const pending = await requests.pendingFor(accountId);
      const [latest] = pending;
      if (!latest) return [];
      return [
        {
          topic: 'banco',
          kind: 'banco.requests',
          actors: pending.slice(0, ACTORS_MAX).map((r) => r.person),
          count: pending.length,
          at: latest.at,
        },
      ];
    },
  };
}

/**
 * «Hemos parado tus envíos» (BAN-32) es un aviso de seguridad: llega aunque se silencie Banco. Su
 * fecha es la del momento en que se pararon, para que una vez visto no vuelva a sonar.
 */
export function walletSecuritySource(fraud: FraudGuard): CenterSource {
  return {
    topic: 'seguridad',
    async notices({ accountId }): Promise<Notice[]> {
      const hold = await fraud.activeHold(accountId);
      if (!hold) return [];
      return [
        {
          id: `banco.hold:${hold.since.toISOString()}`,
          topic: 'seguridad',
          kind: 'banco.hold',
          actors: [],
          others: 0,
          ref: null,
          detail: null,
          at: hold.since.toISOString(),
        },
      ];
    },
  };
}
