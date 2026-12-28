import type { MessagingRuntime } from '@/messaging/runtime';
import { FakeMessagingServer } from './messaging';
import { TEST_ACCOUNT } from './router';

/** Varias cuentas con uno o más móviles cada una, contra el mismo servidor y con un reloj común. */
export const M = TEST_ACCOUNT.id;
export const [L, J, X] = [2, 3, 4].map(
  (n) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`,
) as [string, string, string];
export const PROFILES = [M, L, J, X].map((accountId, i) => ({
  accountId,
  username: `u${i}`,
  displayName: `P${i}`,
  verified: false,
}));
export const DAY = 86_400_000;

/** El servidor de la prueba en curso. */
export const net = { server: new FakeMessagingServer() };
let ahead = 0;
export const now = () => new Date(Date.now() + ahead);
export const phone = (accountId: string, device?: number) =>
  net.server.runtime(accountId, PROFILES, { now, ...(device ? { device } : {}) });
export const settle = async (...all: MessagingRuntime[]) => {
  for (let i = 0; i < 4; i++) for (const r of all) await r.sync();
};
export const texts = async (r: MessagingRuntime, peer: string) =>
  (await r.thread('social', peer)).flatMap((m) => (m.body.kind === 'text' ? [m.body.text] : []));
export const members = async (r: MessagingRuntime, g: string) =>
  (await r.group(g))?.members.map((m) => m.accountId).sort();
export const add = (r: MessagingRuntime, g: string, accountId: string) =>
  r.updateGroup(g, (s) => ({ ...s, members: [...s.members, { accountId, role: 'member' }] }));
export const remove = (r: MessagingRuntime, g: string, accountId: string) =>
  r.updateGroup(g, (s) => ({ ...s, members: s.members.filter((m) => m.accountId !== accountId) }));
export const friends = async (...all: MessagingRuntime[]) => {
  for (const r of all)
    for (const { accountId } of PROFILES)
      if (accountId !== r.accountId) await r.accept(accountId, 'social');
};

/** Pasa el tiempo para todos. */
export const wait = (ms: number) => void (ahead += ms);

export function restart() {
  ahead = 0;
  net.server = new FakeMessagingServer();
  net.server.now = now;
}
