/** Lo pagado en otros pilares: topes, cuenta parada, devoluciones, presupuesto y cashback (D-205). */
import { uuidv7 } from '@lumen/crypto';
import { addDays, dayOf } from '../calendar';
import { detectSubscriptions } from '../subscriptions';
import {
  balance,
  env,
  JORDI,
  LAIA,
  later,
  ledgerTotal,
  MARTA,
  MINUTE,
  OPENING,
  pay,
  topup,
  useWallet,
  wallet,
} from './support';

useWallet();

const DAY = 24 * 60 * MINUTE;
const buy = (amountCents: number, idempotencyKey = uuidv7()) =>
  wallet().merchants.charge(
    MARTA,
    { amountCents, merchant: 'Can Segre', idempotencyKey },
    'comida',
  );
const refund = (movementId: string, amountCents: number) =>
  wallet().merchants.refund(MARTA, { movementId, amountCents, idempotencyKey: uuidv7() });

describe('Topes y cuenta parada (SEG-72, BAN-32)', () => {
  const limit = { code: 'SPENDING_LIMIT' };

  test('una cuenta parada no paga en otros pilares, y lo ya cobrado se sigue diciendo', async () => {
    await topup(MARTA, 10_000);
    const key = uuidv7();
    const paid = await buy(1000, key);
    await wallet().fraud.hold(MARTA);
    await expect(buy(1000)).rejects.toMatchObject({ code: 'PAYMENTS_HELD' });
    expect((await buy(1000, key)).id).toBe(paid.id);
    // Tampoco una medida posterior esconde un cobro que ya se hizo.
    env.identity.add(MARTA, 'martasoler', false);
    expect((await buy(1000, key)).id).toBe(paid.id);
    await expect(buy(1000)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await balance(MARTA)).toBe(9000);
  });

  test('comprar y enviar comparten tope, y lo devuelto deja de contar', async () => {
    wallet().ctx.limits = { dailyCents: 10_000, monthlyCents: 15_000 };
    await topup(MARTA, 50_000);
    const { id } = await buy(6000);
    await expect(pay(MARTA, LAIA, 4001)).rejects.toMatchObject(limit);
    await pay(MARTA, LAIA, 4000);
    await expect(buy(1)).rejects.toMatchObject(limit);
    await refund(id, 1000);
    await refund(id, 500);
    await expect(buy(1501)).rejects.toMatchObject(limit);
    await buy(1500);
    later(2 * DAY);
    await expect(buy(5001)).rejects.toMatchObject(limit);
    await buy(5000);
    expect(await ledgerTotal()).toBe(0);
  });
});

describe('Cashback tras una devolución tardía (BAN-21)', () => {
  test('lo devuelto después de abonarlo se descuenta del siguiente', async () => {
    await topup(MARTA, 50_000);
    const first = await buy(10_000);
    later(4 * DAY);
    await wallet().cashback.claim(MARTA, uuidv7());
    await refund(first.id, 10_000);
    expect(await wallet().cashback.summary(MARTA)).toEqual({ pendingCents: 0, earnedCents: 100 });
    await buy(8000);
    await buy(3050);
    later(4 * DAY);
    // 1 % de 110,50 € son 1,10 €, y 1 € ya se abonó por la compra devuelta.
    expect(await wallet().cashback.summary(MARTA)).toEqual({ pendingCents: 10, earnedCents: 100 });
    expect((await wallet().cashback.claim(MARTA, uuidv7())).amountCents).toBe(10);
    await expect(wallet().cashback.claim(MARTA, uuidv7())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('los céntimos sueltos de cada abono no se pierden', async () => {
    await topup(MARTA, 50_000);
    await buy(150);
    later(4 * DAY);
    expect((await wallet().cashback.claim(MARTA, uuidv7())).amountCents).toBe(1);
    await buy(150);
    later(4 * DAY);
    expect((await wallet().cashback.claim(MARTA, uuidv7())).amountCents).toBe(2);
  });
});

describe('Presupuesto y detalle tras una devolución', () => {
  test('el aviso baja o desaparece si lo devuelto deja el gasto por debajo', async () => {
    await topup(MARTA, 50_000);
    await wallet().insights.setBudget(MARTA, 10_000);
    const { id } = await buy(8500);
    const { at } = (await wallet().insights.budgetAlert(MARTA))!;
    later();
    const second = await buy(2000);
    expect(await wallet().insights.budgetAlert(MARTA)).toMatchObject({ percent: 100 });
    await refund(second.id, 2000);
    expect(await wallet().insights.budgetAlert(MARTA)).toMatchObject({ percent: 80, at });
    await refund(id, 8500);
    expect(await wallet().insights.budgetAlert(MARTA)).toBeNull();
  });

  test('el detalle dice cuánto se ha devuelto, y nada si no se ha devuelto', async () => {
    await topup(MARTA, 50_000);
    const { id } = await buy(2000);
    expect(await wallet().details.get(MARTA, id)).not.toHaveProperty('refundedCents');
    await refund(id, 500);
    await refund(id, 200);
    expect(await wallet().details.get(MARTA, id)).toMatchObject({ refundedCents: 700 });
  });
});

describe('Pedir y dividir sin delatar a nadie', () => {
  const split = (people: string[]) =>
    wallet().splits.create(MARTA, { totalCents: 3000, concept: 'Cena', people });

  test('a quien tiene una medida o no está verificado se le ve como si no existiera', async () => {
    const hidden = { code: 'NOT_FOUND' };
    const ask = (from: string) =>
      wallet().requests.create(MARTA, { from, amountCents: 500, concept: 'Taxi' });
    env.identity.add(LAIA, 'laiagiro', false);
    await expect(ask(LAIA)).rejects.toMatchObject(hidden);
    await expect(split([LAIA])).rejects.toMatchObject(hidden);
    // La medida propia sí se dice.
    env.identity.add(LAIA, 'laiagiro');
    env.identity.add(MARTA, 'martasoler', false);
    await expect(ask(LAIA)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(split([LAIA])).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('la parte de quien ya no está sigue contando, sin su nombre', async () => {
    env.identity.add(JORDI, 'jordimas');
    await wallet().accounts.open(JORDI, OPENING);
    await split([LAIA, JORDI]);
    const [whole] = await wallet().splits.list(MARTA);
    expect(whole).not.toHaveProperty('unnamed');
    env.identity.remove(JORDI);
    const [left] = await wallet().splits.list(MARTA);
    expect(left).toMatchObject({
      shares: [{ person: { accountId: LAIA }, status: 'pendiente' }],
      unnamed: ['pendiente'],
    });
  });
});

test('la lista junta lo que sale y lo que entra en orden, página a página', async () => {
  await topup(MARTA, 100_000);
  for (let i = 0; i < 35; i++) {
    later(1000);
    await (i % 3 ? buy(100 + i) : topup(MARTA, 100 + i));
  }
  const first = await wallet().movements.list(MARTA, { filter: 'todo' });
  const second = await wallet().movements.list(MARTA, { filter: 'todo', cursor: first.next! });
  const ids = [...first.movements, ...second.movements].map(({ id }) => id);
  expect(first.movements).toHaveLength(30);
  expect(second.next).toBeNull();
  expect(new Set(ids).size).toBe(36);
  expect(ids).toEqual([...ids].sort().reverse());
  const all = await wallet().movements.list(MARTA, { filter: 'ingresos' });
  expect(all.movements.every(({ amountCents }) => amountCents > 0)).toBe(true);
  expect(all.movements).toHaveLength(13);
});

test('programar dos veces con la misma clave y otro día es otra operación', async () => {
  const startsOn = (days: number) => addDays(dayOf(env.clock.now()), days);
  const schedule = (days: number, idempotencyKey: string) =>
    wallet().scheduled.create(MARTA, {
      to: LAIA,
      amountCents: 500,
      concept: 'Piso',
      every: 'semanal',
      startsOn: startsOn(days),
      idempotencyKey,
    });
  const key = uuidv7();
  const { id } = await schedule(3, key);
  expect((await schedule(3, key)).id).toBe(id);
  await expect(schedule(5, key)).rejects.toMatchObject({ code: 'CONFLICT' });
});

describe('Suscripciones que cambian (BAN-08)', () => {
  const charges = (...list: [string, number][]) =>
    list.map(([iso, amountCents]) => ({
      merchant: 'Cinema Plus',
      amountCents,
      at: new Date(`${iso}T12:00:00Z`),
    }));
  const on = (iso: string) => new Date(`${iso}T18:00:00Z`);

  test('una subida de precio sigue siendo la misma suscripción', () => {
    const found = detectSubscriptions(
      charges(['2027-03-02', 1299], ['2027-02-01', 999], ['2027-01-02', 999]),
      on('2027-03-03'),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      amountCents: 1299,
      previousCents: 999,
      nextOn: '2027-04-02',
      yearlyCents: 12 * 1299,
    });
  });

  test('un cargo repetido a los pocos días no rompe el ritmo', () => {
    const found = detectSubscriptions(
      charges(['2027-02-03', 999], ['2027-02-01', 999], ['2027-01-02', 999]),
      on('2027-02-05'),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).not.toHaveProperty('previousCents');
  });

  test('una compra suelta en el mismo comercio no es un cambio de precio', () => {
    const found = detectSubscriptions(
      charges(['2027-02-10', 450], ['2027-02-01', 999], ['2027-01-02', 999]),
      on('2027-02-12'),
    );
    expect(found).toMatchObject([{ amountCents: 999, nextOn: '2027-03-01' }]);
  });
});
