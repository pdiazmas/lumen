import type { CenterSource, HomeItem, Movement, MovementKind, Notice } from '@lumen/contracts';
import type { AccountService } from './accounts';
import type { CardService } from './cards';
import type { WalletContext } from './context';
import type { FraudGuard } from './fraud';
import type { InsightService } from './insights';
import type { MovementService } from './movements';
import type { RequestService } from './requests';
import type { ScheduledPaymentService } from './scheduled';

const RECENT_MS = 7 * 24 * 3600_000;
/** Los de seguridad esperan a quien ha estado fuera: tanto como los de sesiones nuevas. */
const SECURITY_MS = 30 * 24 * 3600_000;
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

const notice = (
  kind: Notice['kind'],
  key: string,
  { at, ...rest }: Pick<Notice, 'ref' | 'detail'> & { actors?: Notice['actors']; at: Date },
): Notice => ({
  id: `${kind}:${key}`,
  topic: 'banco',
  kind,
  actors: [],
  others: 0,
  ...rest,
  at: at.toISOString(),
});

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
  cards: CardService,
  insights: InsightService,
): CenterSource {
  return {
    topic: 'banco',

    async notices({ accountId }): Promise<Notice[]> {
      const account = await accounts.find(accountId);
      if (!account) return [];
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const [latest, pending, answered, planned, failures, declines, budget] = await Promise.all([
        movements.since(accountId, since, ['pago', ...CHARGES, ...INCOMES], MOVEMENTS_MAX),
        requests.pendingFor(accountId),
        requests.answeredSince(accountId, since),
        scheduled.paidSince(account.id, since),
        scheduled.failures(accountId, since),
        cards.declinesSince(accountId, since),
        insights.budgetAlert(accountId),
      ]);
      const paidRequests = new Set(answered.map((request) => request.transferId));
      const kindOf = (m: Movement): Notice['kind'] | null => {
        if (m.kind === 'pago' && m.amountCents > 0) {
          // Quien pagó ya no tiene cuenta: el dinero ha llegado igual.
          if (!m.counterparty) return 'banco.income';
          return paidRequests.has(m.id) ? 'banco.requestPaid' : 'banco.payment';
        }
        // De lo que uno paga a otra persona solo se avisa si salió solo, en su fecha.
        if (m.kind === 'pago') return planned.has(m.id) ? 'banco.scheduledPaid' : null;
        if (m.amountCents < 0) return CHARGES.includes(m.kind) ? 'banco.charge' : null;
        return INCOMES.includes(m.kind) ? 'banco.income' : null;
      };
      const payments = latest.flatMap((m) => {
        const kind = kindOf(m);
        if (!kind) return [];
        const actors = m.kind === 'pago' && m.counterparty ? [m.counterparty] : [];
        const detail = String(Math.abs(m.amountCents));
        return [notice(kind, m.id, { actors, ref: m.id, detail, at: new Date(m.at) })];
      });
      const asked = pending.map((r) =>
        notice('banco.request', r.id, {
          actors: [r.person],
          ref: r.id,
          detail: String(r.amountCents),
          at: new Date(r.at),
        }),
      );
      const declined = answered
        .filter((r) => r.status === 'rechazada')
        .map((r) =>
          notice('banco.requestDeclined', r.id, {
            actors: [r.person],
            ref: r.id,
            detail: String(r.amountCents),
            at: r.resolvedAt,
          }),
        );
      const failed = failures.map(({ id, amountCents, failedAt }) =>
        notice('banco.scheduledFailed', `${id}:${failedAt.getTime()}`, {
          ref: id,
          detail: String(amountCents),
          at: failedAt,
        }),
      );
      const refused = declines.map(({ id, cardId, amountCents, createdAt }) =>
        notice('banco.cardDeclined', id, {
          ref: cardId,
          detail: String(amountCents),
          at: createdAt,
        }),
      );
      const overBudget = budget
        ? [
            notice('banco.budget', `${budget.month}:${budget.percent}`, {
              ref: budget.month,
              detail: String(budget.percent),
              at: budget.at,
            }),
          ]
        : [];
      return [...failed, ...refused, ...overBudget, ...payments, ...declined, ...asked];
    },

    async homeItems({ accountId }): Promise<HomeItem[]> {
      const pending = await requests.pendingFor(accountId);
      const [latest] = pending;
      if (!latest) return [];
      return [
        {
          topic: 'banco',
          kind: 'banco.requests',
          actors: [...new Map(pending.map((r) => [r.person.accountId, r.person])).values()].slice(
            0,
            ACTORS_MAX,
          ),
          count: pending.length,
          at: latest.at,
        },
      ];
    },
  };
}

/**
 * Avisos de seguridad de Banco, que llegan aunque se silencie Banco: «hemos parado tus envíos»
 * (BAN-32), lo enviado a alguien nuevo y lo que se programa. Quien lo ha hecho ya lo sabe; quien no,
 * se entera (R7A-02). Su fecha es la de lo que pasó, para que una vez vistos no vuelvan a sonar.
 */
export function walletSecuritySource(
  ctx: WalletContext,
  accounts: AccountService,
  fraud: FraudGuard,
  scheduled: ScheduledPaymentService,
): CenterSource {
  return {
    topic: 'seguridad',
    async notices({ accountId }): Promise<Notice[]> {
      const account = await accounts.find(accountId);
      if (!account) return [];
      const since = new Date(ctx.clock.now().getTime() - SECURITY_MS);
      const [hold, sent, planned] = await Promise.all([
        fraud.activeHold(accountId),
        fraud.newPayees(account.id, since),
        scheduled.createdSince(accountId, since),
      ]);
      const security = (
        kind: Notice['kind'],
        key: string,
        rest: { ref: string | null; detail: string | null; at: Date },
      ) => ({ ...notice(kind, key, rest), topic: 'seguridad' as const });
      const moved = (kind: Notice['kind'], rows: { id: string; amountCents: number; at: Date }[]) =>
        rows.map(({ id, amountCents, at }) =>
          security(kind, id, { ref: id, detail: String(amountCents), at }),
        );
      return [
        ...(hold
          ? [
              security('banco.hold', hold.since.toISOString(), {
                ref: null,
                detail: null,
                at: hold.since,
              }),
            ]
          : []),
        ...moved('banco.newPayee', sent),
        ...moved('banco.scheduled', planned),
      ];
    },
  };
}
