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
    wallet().ctx.limits = { dailyCents: 10_000, monthlyCents: 15_000, payrollCents: 50_000 };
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
    // Volver a pasarlo es un aviso nuevo, con su fecha.
    later();
    await buy(9000);
    const again = (await wallet().insights.budgetAlert(MARTA))!;
    expect(again.percent).toBe(80);
    expect(again.at.getTime()).toBeGreaterThan(at.getTime());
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

  const seen = (iso: string, ...list: [string, number][]) =>
    detectSubscriptions(charges(...list), on(iso)).map(
      ({ amountCents, previousCents, nextOn }) => [amountCents, previousCents, nextOn] as const,
    );

  test('una compra suelta en el mismo comercio no es un cambio de precio', () => {
    const base: [string, number][] = [
      ['2027-02-10', 499],
      ['2027-01-10', 499],
    ];
    const steady = [[499, undefined, '2027-03-10']];
    expect(seen('2027-02-20', ['2027-02-19', 450], ...base)).toEqual(steady);
    // Ni aunque caiga cerca del cargo que toca, ni si cuesta mucho más.
    expect(seen('2027-03-09', ['2027-03-08', 600], ...base)).toEqual(steady);
    expect(seen('2027-03-11', ['2027-03-08', 8900], ...base)).toEqual(steady);
  });

  test('dos cambios seguidos, o una promoción de un mes, no la hacen desaparecer', () => {
    const start: [string, number][] = [
      ['2027-02-10', 999],
      ['2027-01-10', 999],
    ];
    expect(seen('2027-04-20', ['2027-04-10', 1199], ['2027-03-10', 1099], ...start)).toEqual([
      [1199, 1099, '2027-05-10'],
    ]);
    expect(seen('2027-04-20', ['2027-04-10', 999], ['2027-03-10', 499], ...start)).toEqual([
      [999, 499, '2027-05-10'],
    ]);
  });

  test('de dos suscripciones del mismo comercio, cambia la que toca ese día', () => {
    const both: [string, number][] = [
      ['2027-02-12', 499],
      ['2027-02-10', 999],
      ['2027-01-12', 499],
      ['2027-01-10', 999],
    ];
    expect(seen('2027-03-11', ['2027-03-10', 1099], ...both)).toEqual([
      [1099, 999, '2027-04-10'],
      [499, undefined, '2027-03-12'],
    ]);
    // Con la primera ya cancelada, el precio nuevo es de la que sigue (R7B-05).
    expect(seen('2027-03-13', ['2027-03-12', 599], ...both)).toEqual([
      [999, undefined, '2027-03-10'],
      [599, 499, '2027-04-12'],
    ]);
  });

  test('dos suscripciones del mismo precio son dos; el menú de cada día, ninguna (R7B-02)', () => {
    const twice: [string, number][] = [
      ['2027-03-20', 299],
      ['2027-03-05', 299],
      ['2027-02-20', 299],
      ['2027-02-05', 299],
    ];
    expect(seen('2027-03-21', ...twice)).toEqual([
      [299, undefined, '2027-04-05'],
      [299, undefined, '2027-04-20'],
    ]);
    // De lunes a viernes, tres semanas.
    const menu = [19, 18, 17, 16, 15, 12, 11, 10, 9, 8, 5, 4, 3, 2, 1].map(
      (day): [string, number] => [`2027-02-${String(day).padStart(2, '0')}`, 1250],
    );
    expect(seen('2027-02-20', ...menu)).toEqual([]);
  });
});

test('se encuentra un movimiento buscando su mismo texto, con ordinales, puntos o emojis', async () => {
  await topup(MARTA, 10_000);
  const concepts = ['Alquiler 1º B', '2ª cuota', 'Fiesta… del sábado', 'Cena ❤️ mamá', 'BAR NÚÑEZ'];
  for (const concept of concepts) {
    await wallet().payments.pay(MARTA, {
      to: LAIA,
      amountCents: 100,
      concept,
      idempotencyKey: uuidv7(),
    });
  }
  const find = async (q: string) =>
    (await wallet().movements.list(MARTA, { filter: 'todo', q })).movements.map((m) => m.concept);
  for (const concept of concepts) expect(await find(concept)).toEqual([concept]);
  expect(await find('fiesta...')).toEqual(['Fiesta… del sábado']);
  expect(await find('nunez')).toEqual(['BAR NÚÑEZ']);
});

describe('Cashback de la Tienda (BAN-21, TIE-04)', () => {
  test('el envío no da cashback, ni lo quita al devolver un pedido de varios', async () => {
    await topup(MARTA, 20_000);
    const paid = await wallet().merchants.charge(
      MARTA,
      {
        amountCents: 8_000,
        rewardCents: 5_000,
        merchant: 'LUMEN Tienda',
        idempotencyKey: uuidv7(),
      },
      'tienda',
    );
    await wallet().merchants.refund(MARTA, {
      ...{ movementId: paid.id, idempotencyKey: uuidv7() },
      ...{ amountCents: 3_000, rewardCents: 2_000 },
    });
    later(60 * DAY);
    expect((await wallet().cashback.summary(MARTA)).pendingCents).toBe(30);
    await refund(paid.id, 5_000);
    expect((await wallet().cashback.summary(MARTA)).pendingCents).toBe(0);
  });
});
