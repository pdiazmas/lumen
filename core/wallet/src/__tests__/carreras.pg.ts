/**
 * Carreras del dinero contra PostgreSQL de verdad (`pnpm test:pg`). PGlite tiene una sola conexión y
 * pone en fila lo que aquí llega a la vez: sin estas pruebas se podría quitar un bloqueo sin que nada
 * avisara. Usa una base propia, que crea y borra.
 */
import { initCrypto, uuidv7 } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { createWallet, SandboxBank, WALLET_MIGRATIONS, type Wallet } from '../index';
import * as schema from '../schema';
import { FakeIdentity } from '../testing';
import { OPENING } from './support';

const SERVER =
  process.env.WALLET_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432';
const DATABASE = `lumen_carreras_${process.pid}`;
const ROUNDS = 5;

let pool: Pool;
let wallet: Wallet;
const identity = new FakeIdentity();
const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };

const admin = async (sql: string) => {
  const client = new Pool({ connectionString: `${SERVER}/postgres` });
  await client.query(sql);
  await client.end();
};

beforeAll(async () => {
  await initCrypto();
  await admin(`create database ${DATABASE}`);
  pool = new Pool({ connectionString: `${SERVER}/${DATABASE}`, max: 12 });
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder: WALLET_MIGRATIONS });
  wallet = createWallet({ db, identity, bank: new SandboxBank(), clock, exteriorWaitDays: 0 });
});
afterAll(async () => {
  await pool.end();
  await admin(`drop database ${DATABASE}`);
});

const person = async (cents = 0) => {
  const id = uuidv7();
  identity.add(id, `p${id.slice(-8)}`);
  await wallet.accounts.open(id, OPENING);
  if (cents) {
    await wallet.payments.topup(id, {
      amountCents: cents,
      source: 'tarjeta',
      idempotencyKey: uuidv7(),
    });
  }
  return id;
};
const balance = async (id: string) => (await wallet.accounts.status(id)).account!.balanceCents;
const pay = (from: string, to: string, amountCents: number, idempotencyKey = uuidv7()) =>
  wallet.payments.pay(from, { to, amountCents, concept: '', idempotencyKey });
const charge = (id: string, amountCents: number) =>
  wallet.merchants.charge(id, { amountCents, merchant: 'M', idempotencyKey: uuidv7() }, 'comida');

/** Lanza `n` operaciones a la vez y dice cuántas salen bien. Un fallo que no sea una regla, se ve. */
async function together(n: number, work: (i: number) => Promise<unknown>): Promise<number> {
  const results = await Promise.allSettled(Array.from({ length: n }, (_, i) => work(i)));
  const broken = results.flatMap((r) =>
    r.status === 'rejected' && !(r.reason as { code?: string }).code?.match(/^[A-Z_]+$/)
      ? [r.reason as Error]
      : [],
  );
  expect(broken).toEqual([]);
  return results.filter((r) => r.status === 'fulfilled').length;
}
/** Cada carrera se repite: una sola vez puede salir bien por suerte. */
const race = (name: string, round: () => Promise<void>) =>
  test(name, async () => {
    for (let i = 0; i < ROUNDS; i++) await round();
  });

race('el mismo saldo no se gasta dos veces', async () => {
  const [from, to] = [await person(1000), await person()];
  expect(await together(6, () => pay(from, to, 900))).toBe(1);
  expect(await balance(from)).toBe(100);
});

race('la misma clave a la vez es un solo pago', async () => {
  const [from, to, key] = [await person(1000), await person(), uuidv7()];
  expect(await together(6, () => pay(from, to, 100, key))).toBe(6);
  expect(await balance(from)).toBe(900);
});

race('los pagos cruzados no se esperan el uno al otro', async () => {
  const [a, b] = [await person(1000), await person(1000)];
  expect(await together(10, (i) => (i % 2 ? pay(a, b, 1) : pay(b, a, 1)))).toBe(10);
});

race('un cobro no se devuelve dos veces', async () => {
  const id = await person(5000);
  const { id: movementId } = await charge(id, 1000);
  const refund = () =>
    wallet.merchants.refund(id, { movementId, amountCents: 1000, idempotencyKey: uuidv7() });
  expect(await together(4, refund)).toBe(1);
  expect(await balance(id)).toBe(5000);
});

race('un recibo no se devuelve dos veces', async () => {
  const id = await person(5000);
  const debit = await wallet.debits.collect(id, {
    creditor: 'Agua',
    amountCents: 1000,
    idempotencyKey: uuidv7(),
  });
  await together(4, () => wallet.debits.giveBack(id, debit.id, uuidv7()));
  expect(await balance(id)).toBe(5000);
});

race('una tarjeta desechable paga una vez', async () => {
  const id = await person(5000);
  const card = await wallet.cards.create(id, { kind: 'desechable' });
  const buy = () =>
    wallet.cards.purchase(id, card.id, {
      amountCents: 100,
      merchant: 'M',
      channel: 'online',
      abroad: false,
      category: null,
      idempotencyKey: uuidv7(),
    });
  expect(await together(4, buy)).toBe(1);
});

race('una petición se paga una vez y con la misma clave se hace una vez', async () => {
  const [payer, asker, key] = [await person(1000), await person(), uuidv7()];
  const ask = () =>
    wallet.requests.create(asker, {
      from: payer,
      amountCents: 100,
      concept: '',
      idempotencyKey: key,
    });
  expect(await together(4, ask)).toBe(4);
  const { requests } = await wallet.requests.list(payer);
  expect(requests).toHaveLength(1);
  const settle = () => wallet.requests.pay(payer, requests[0]!.id, { idempotencyKey: uuidv7() });
  expect(await together(4, settle)).toBe(1);
  expect(await balance(asker)).toBe(100);
});

race('nadie deja más peticiones pendientes de las que caben', async () => {
  const [payer, asker] = [await person(), await person()];
  const ask = () => wallet.requests.create(asker, { from: payer, amountCents: 1, concept: '' });
  expect(await together(9, ask)).toBe(5);
});

race('pedir el cashback y devolver a la vez no se interbloquean ni abonan de más', async () => {
  const id = await person(50_000);
  const charges: { id: string }[] = [];
  for (let i = 0; i < 5; i++) charges.push(await charge(id, 1000));
  clock.offsetMs += 4 * 24 * 3600_000;
  await together(6, (i) =>
    i === 5
      ? wallet.cashback.claim(id, uuidv7())
      : wallet.merchants.refund(id, {
          movementId: charges[i]!.id,
          amountCents: 500,
          idempotencyKey: uuidv7(),
        }),
  );
  expect(await balance(id)).toBeGreaterThanOrEqual(47_500 + 25);
  expect(await balance(id)).toBeLessThanOrEqual(47_500 + 50);
});

race('lo cobrado para los comercios no se liquida dos veces', async () => {
  const merchants = await wallet.accounts.system('comercios');
  await charge(await person(5000), 1000);
  const cents = await wallet.ledger.balance(merchants.id);
  const owners = [await person(), await person(), await person()];
  const payout = (i: number) =>
    wallet.merchants.payout(owners[i]!, {
      amountCents: cents - 100,
      feeCents: 100,
      merchant: 'M',
      idempotencyKey: uuidv7(),
    });
  expect(await together(3, payout)).toBe(1);
  expect(await wallet.ledger.balance(merchants.id)).toBe(0);
});

test('un pago programado sale una vez y cancelarlo a medias espera a que acabe', async () => {
  const [from, to] = [await person(1000), await person()];
  const startsOn = new Date(clock.now().getTime() + 48 * 3600_000).toISOString().slice(0, 10);
  const plan = { to, amountCents: 100, concept: '', every: 'semanal', startsOn } as const;
  const { id } = await wallet.scheduled.create(from, plan);
  clock.offsetMs += 3 * 24 * 3600_000;
  const events: string[] = [];
  let cancelled: Promise<unknown> | undefined;
  const { bank } = wallet.ctx;
  const transfer = bank.transfer.bind(bank);
  // La persona cancela justo cuando el banco está moviendo el dinero.
  const spy = jest.spyOn(bank, 'transfer').mockImplementationOnce(async (order) => {
    cancelled = wallet.scheduled.cancel(from, id).then(() => events.push('cancelado'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    events.push('pagado');
    return transfer(order);
  });
  const paid = await Promise.all([wallet.scheduled.runDue(), wallet.scheduled.runDue()]);
  await cancelled;
  spy.mockRestore();
  expect(paid.sort()).toEqual([0, 1]);
  expect(events).toEqual(['pagado', 'cancelado']);
  expect(await balance(from)).toBe(900);
  expect(await wallet.scheduled.list(from)).toEqual([]);
});

test('el libro acaba a cero y nadie en negativo', async () => {
  const { rows } = await pool.query<{ total: string; negative: string }>(
    `with balances as (
       select a.system, sum(e.amount_cents) as cents
       from wallet.entries e join wallet.accounts a on a.id = e.account_id group by a.id
     )
     select sum(cents) as total, count(*) filter (where cents < 0 and system is null) as negative
     from balances`,
  );
  expect(rows[0]).toEqual({ total: '0', negative: '0' });
});

race('a quien se da de baja a la vez no le queda una petición pendiente', async () => {
  for (let i = 0; i < 10; i++) {
    const [payer, asker] = [await person(), await person()];
    await Promise.allSettled([
      wallet.requests.create(asker, { from: payer, amountCents: 1, concept: '' }),
      wallet.purgeAccount(payer),
    ]);
    const left = await wallet.requests.export(asker);
    expect(left.filter(({ status }) => status === 'pendiente')).toEqual([]);
  }
});
