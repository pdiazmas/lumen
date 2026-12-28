/** Lo que comparten las pruebas de la Cartera: dos personas con cuenta y una sin verificar. */
import { uuidv7 } from '@lumen/crypto';
import { setupWallet } from '../testing';

export const MARTA = '01900000-0000-7000-8000-000000000001';
export const LAIA = '01900000-0000-7000-8000-000000000002';
export const JORDI = '01900000-0000-7000-8000-000000000003';
export const NADIE = '01900000-0000-7000-8000-00000000000f';
export const OPENING = {
  address: 'Carrer Major 1, Lleida',
  employment: 'empleado',
  acceptTerms: true,
} as const;
export const MINUTE = 60_000;

export let env: Awaited<ReturnType<typeof setupWallet>>;
export const wallet = () => env.wallet;
export const later = (ms = MINUTE) => {
  env.clock.offsetMs += ms;
};
export const balance = async (ownerId: string) =>
  (await wallet().accounts.status(ownerId)).account?.balanceCents;
export const topup = (ownerId: string, amountCents: number, idempotencyKey = uuidv7()) =>
  wallet().payments.topup(ownerId, { amountCents, source: 'tarjeta', idempotencyKey });
export const pay = (from: string, to: string, amountCents: number, idempotencyKey = uuidv7()) =>
  wallet().payments.pay(from, { to, amountCents, concept: 'Cena del viernes', idempotencyKey });
/** Deja la cuenta a cero enviando lo que quede: sin eso no hay baja (EST-45). */
export const drain = async (ownerId: string, to: string) => {
  const account = await wallet().accounts.require(ownerId);
  const { balanceCents } = await wallet().accounts.view(account);
  if (balanceCents > 0) await pay(ownerId, to, balanceCents);
};
/** Suma de todos los apuntes del libro: tiene que ser siempre cero. */
export const ledgerTotal = async () => {
  const { rows } = await env.client.query<{ total: string }>(
    'select coalesce(sum(amount_cents), 0) as total from wallet.entries',
  );
  return Number(rows[0]!.total);
};

/** Quien mira el centro de avisos. */
export const viewer = (accountId: string) => ({ accountId, sessionId: uuidv7() });

/** Cada prueba empieza con una Cartera nueva. */
export function useWallet() {
  beforeEach(async () => {
    env = await setupWallet();
    env.identity.add(MARTA, 'martasoler');
    env.identity.add(LAIA, 'laiagiro');
    env.identity.add(JORDI, 'jordimas', false);
    await wallet().accounts.open(MARTA, OPENING);
    await wallet().accounts.open(LAIA, OPENING);
  });
  afterEach(() => env.close());
}
