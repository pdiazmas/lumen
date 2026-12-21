import type { CenterSource, HomeItem, Notice } from '@lumen/contracts';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { MovementService } from './movements';
import type { RequestService } from './requests';

const RECENT_MS = 7 * 24 * 3600_000;
const ACTORS_MAX = 3;

/**
 * Lo que la Cartera aporta al centro del Núcleo (BAN-34, TRV-02, TRV-04): el dinero que te han
 * enviado esta semana y las peticiones que esperan tu respuesta. El importe viaja en céntimos en
 * `detail`; el concepto no sale de la Cartera.
 */
export function walletCenterSource(
  ctx: WalletContext,
  accounts: AccountService,
  movements: MovementService,
  requests: RequestService,
): CenterSource {
  return {
    topic: 'banco',

    async notices({ accountId }): Promise<Notice[]> {
      if (!(await accounts.find(accountId))) return [];
      const since = ctx.clock.now().getTime() - RECENT_MS;
      const [{ movements: received }, pending] = await Promise.all([
        movements.list(accountId, { filter: 'personas' }),
        requests.pendingFor(accountId),
      ]);
      const payments: Notice[] = received
        .filter((m) => m.amountCents > 0 && m.counterparty && Date.parse(m.at) >= since)
        .map((m) => ({
          id: `banco.payment:${m.id}`,
          topic: 'banco',
          kind: 'banco.payment',
          actors: [m.counterparty!],
          others: 0,
          ref: m.id,
          detail: String(m.amountCents),
          at: m.at,
        }));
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
      return [...payments, ...asked];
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
