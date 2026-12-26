/** Lo que frena o delata a quien usa la cuenta de otra persona (ronda 7, D-207). */
import { REQUESTS_PER_DAY_MAX, type NoticeKind } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { addDays, dayOf } from '../calendar';
import { sandboxIban } from '../index';
import {
  balance,
  env,
  JORDI,
  LAIA,
  MARTA,
  MINUTE,
  pay,
  topup,
  useWallet,
  viewer,
  wallet,
} from './support';

useWallet();

const DAY = 24 * 60 * MINUTE;
const NOT_FOUND = { code: 'NOT_FOUND' };
const security = async (kind: NoticeKind) =>
  (await wallet().securityCenter.notices!(viewer(MARTA))).filter((notice) => notice.kind === kind);
const plan = (idempotencyKey = uuidv7()) =>
  wallet().scheduled.create(MARTA, {
    to: LAIA,
    amountCents: 1500,
    concept: 'Alquiler',
    every: 'mensual',
    startsOn: addDays(dayOf(env.clock.now()), 1),
    idempotencyKey,
  });
const ask = (idempotencyKey = uuidv7()) =>
  wallet().requests.create(MARTA, {
    from: LAIA,
    amountCents: 700,
    concept: 'Cine',
    idempotencyKey,
  });

describe('Avisos de seguridad (R7A-02)', () => {
  test('lo enviado a alguien nuevo avisa al llegar a 100 €, una vez y con el total', async () => {
    await topup(MARTA, 100_000);
    await pay(MARTA, LAIA, 6000);
    expect(await security('banco.newPayee')).toEqual([]);
    const second = await pay(MARTA, LAIA, 6000);
    await pay(MARTA, LAIA, 20_000);
    expect(await security('banco.newPayee')).toMatchObject([
      { topic: 'seguridad', ref: second.id, detail: '12000', at: second.at },
    ]);
    // Quien vuelve de vacaciones aún lo ve, y sigue siendo uno solo.
    env.clock.offsetMs += 8 * DAY;
    await pay(MARTA, LAIA, 20_000);
    expect(await security('banco.newPayee')).toMatchObject([{ ref: second.id }]);
    // Pasado el mes, Laia ya es conocida.
    env.clock.offsetMs += 31 * DAY;
    await pay(MARTA, LAIA, 20_000);
    expect(await security('banco.newPayee')).toEqual([]);
  });

  test('también una transferencia a otro banco y lo que se programa', async () => {
    await topup(MARTA, 100_000);
    env.clock.offsetMs += 8 * DAY;
    const sent = await wallet().sepa.send(MARTA, {
      iban: sandboxIban('0000000042'),
      beneficiary: 'Pepe',
      amountCents: 30_000,
      concept: '',
      instant: true,
      idempotencyKey: uuidv7(),
    });
    const planned = await plan();
    expect(await security('banco.newPayee')).toMatchObject([{ ref: sent.id, detail: '30000' }]);
    expect(await security('banco.scheduled')).toMatchObject([{ ref: planned.id, detail: '1500' }]);
    // Quien no tiene cuenta no tiene avisos.
    expect(await wallet().securityCenter.notices!(viewer(JORDI))).toEqual([]);
  });
});

test('ni pagar ni programar dicen si alguien tiene una medida; lo ya programado sale (R7A-03)', async () => {
  await topup(MARTA, 10_000);
  await plan();
  env.identity.restricted.add(LAIA);
  await expect(plan()).rejects.toMatchObject(NOT_FOUND);
  await expect(pay(MARTA, LAIA, 1)).rejects.toMatchObject(NOT_FOUND);
  await expect(wallet().payments.payee(MARTA, LAIA)).rejects.toMatchObject(NOT_FOUND);
  env.clock.offsetMs += DAY;
  expect(await wallet().scheduled.runDue()).toBe(1);
  expect(await balance(LAIA)).toBe(1500);
  // Una nómina es dinero que ya se debe.
  await wallet().payments.payroll(
    MARTA,
    { to: LAIA, amountCents: 100, concept: 'Turno', idempotencyKey: uuidv7() },
    'turno:1',
  );
  expect(await balance(LAIA)).toBe(1600);
});

describe('Peticiones (R7A-04)', () => {
  test('retirarlas y volver a pedir también tiene tope, y se puede otro día', async () => {
    for (let i = 0; i < REQUESTS_PER_DAY_MAX; i++) {
      await wallet().requests.cancel(MARTA, (await ask()).id);
    }
    await expect(ask()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    // A quien se le pidió no le queda ninguna a la vista; a quien pidió, sí.
    expect((await wallet().requests.list(LAIA)).requests).toEqual([]);
    expect((await wallet().requests.list(MARTA)).requests).toHaveLength(REQUESTS_PER_DAY_MAX);
    env.clock.offsetMs += DAY + MINUTE;
    await expect(ask()).resolves.toBeTruthy();
  });

  test('las que esperan respuesta salen primero', async () => {
    const waiting = await ask();
    env.clock.offsetMs += MINUTE;
    await wallet().requests.decline(LAIA, (await ask()).id);
    const { requests } = await wallet().requests.list(LAIA);
    expect(requests.map(({ status }) => status)).toEqual(['pendiente', 'rechazada']);
    expect(requests[0]!.id).toBe(waiting.id);
  });
});

test('deshacer algo suelta su clave: hacerlo otra vez igual no devuelve lo deshecho (R7B-01)', async () => {
  const key = uuidv7();
  const planned = await plan(key);
  await wallet().scheduled.cancel(MARTA, planned.id);
  expect((await plan(key)).id).not.toBe(planned.id);
  expect(await wallet().scheduled.list(MARTA)).toHaveLength(1);

  const asked = await ask(key);
  await wallet().requests.cancel(MARTA, asked.id);
  expect(await ask(key)).toMatchObject({ status: 'pendiente' });

  const pot = { name: 'Viaje', goalCents: null, idempotencyKey: key };
  await wallet().pots.close(MARTA, (await wallet().pots.create(MARTA, pot)).id);
  await wallet().pots.create(MARTA, pot);
  expect((await wallet().pots.list(MARTA)).pots).toHaveLength(1);
});

test('quien vende no se queda sin cobrar por gastar la clave de su ingreso (R9A-03)', async () => {
  await topup(MARTA, 10_000);
  await wallet().merchants.charge(
    MARTA,
    { amountCents: 2000, merchant: 'Can Segre', idempotencyKey: uuidv7() },
    'comida',
  );
  const settlementId = uuidv7();
  await topup(LAIA, 100);
  const before = await balance(LAIA);
  await pay(LAIA, MARTA, 1, settlementId);
  const payout = () =>
    wallet().merchants.payout(LAIA, {
      amountCents: 1500,
      feeCents: 500,
      merchant: 'Can Segre',
      idempotencyKey: settlementId,
    });
  const { id } = await payout();
  expect((await payout()).id).toBe(id);
  expect(await balance(LAIA)).toBe(before! - 1 + 1500);
});

test('gastar la clave de una devolución no la deja sin hacer, ni la repite (R7A-06)', async () => {
  await topup(MARTA, 10_000);
  const charge = await wallet().merchants.charge(
    MARTA,
    { amountCents: 2000, merchant: 'Can Segre', idempotencyKey: uuidv7() },
    'comida',
  );
  const orderId = uuidv7();
  await pay(MARTA, LAIA, 1, orderId);
  const refund = () =>
    wallet().merchants.refund(MARTA, {
      movementId: charge.id,
      amountCents: 2000,
      idempotencyKey: orderId,
    });
  const { id } = await refund();
  expect((await refund()).id).toBe(id);
  expect(await balance(MARTA)).toBe(9999);
});
