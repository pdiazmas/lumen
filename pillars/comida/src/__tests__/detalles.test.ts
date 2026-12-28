import { WAITLIST_MAX } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '../schema';
import { DELIVERY, EARNED, deliveryCents, earnedCents } from '../settlements';
import { setupVenue } from '../testing';

/** Reglas que nadie echaría en falta hasta que fallaran (ronda 8, R8A y R8B). */

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const POL = '01900000-0000-7000-8000-000000000003';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const FEE = 250;

let env: Awaited<ReturnType<typeof setupVenue>>;
const comida = () => env.comida;
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};

beforeEach(async () => {
  env = await setupVenue(LAIA, { deliveryFeeCents: FEE, priceCents: 1000 });
  for (const id of [MARTA, POL]) env.wallet.balances.set(id, 100_000);
});
afterEach(() => env.close());

const order = async (who = MARTA, expectedTotalCents = 1000 + FEE, groupId?: string) => {
  later(1000);
  return comida().orders.create(who, {
    restaurantId: env.venueId,
    mode: 'domicilio',
    items: [{ dishId: env.stewId, quantity: 1, note: '' }],
    address: 'Carrer Major 14',
    instructions: '',
    contactless: false,
    expectedTotalCents,
    idempotencyKey: uuidv7(),
    ...(groupId ? { groupId } : {}),
  });
};
const missing = { reason: 'no-llego' as const, items: [], text: '' };

describe('El envío de un grupo que no llegó (R8A-04)', () => {
  /** Marta paga el envío y se va a tiempo: se queda guardado para la parte de Pol. */
  const kept = async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: env.venueId,
      mode: 'domicilio',
      address: 'Carrer Major 14',
    });
    const payer = await order(MARTA, 1000 + FEE, group.id);
    const guest = await order(POL, 1000, group.id);
    await comida().orders.cancel(MARTA, payer.id);
    expect(env.wallet.balance(MARTA)).toBe(100_000 - FEE);
    return { group, payer, guest };
  };

  test('vuelve a quien lo pagó si no se le llevó nada a nadie', async () => {
    const { guest } = await kept();
    later(2 * HOUR);
    await comida().claims.report(POL, guest.id, missing);
    await comida().owners.answerClaim(LAIA, guest.id, { refund: true });
    expect(env.wallet.balance(MARTA)).toBe(100_000);
    expect(env.wallet.balance(POL)).toBe(100_000);
    expect(await comida().settlements.heldCents()).toBe(0);
  });

  test('se queda si a otra parte sí se le llevó', async () => {
    const { group, guest } = await kept();
    await order(POL, 1000, group.id);
    later(2 * HOUR);
    await comida().claims.report(POL, guest.id, missing);
    await comida().owners.answerClaim(LAIA, guest.id, { refund: true });
    expect(env.wallet.balance(MARTA)).toBe(100_000 - FEE);
  });

  test('no se liquida mientras la parte que queda se pueda reclamar o esté reclamada', async () => {
    env.wallet.balances.set(LAIA, 0);
    const { guest } = await kept();
    await order();
    later(20 * HOUR);
    await comida().claims.report(POL, guest.id, missing);
    await comida().owners.answerClaim(LAIA, guest.id, { refund: false, answer: 'Se entregó' });
    later(10 * HOUR);
    await comida().settlements.settle(LAIA, env.venueId);
    await comida().claims.answer('soporte', guest.id, true);
    expect(env.wallet.balance(MARTA)).toBe(100_000 - 1000 - FEE);
  });
});

describe('Lo que decide LUMEN (R8A-03)', () => {
  const verdictOf = async (id: string) =>
    (await comida().panel.orders(LAIA, env.venueId)).orders.find((row) => row.id === id)!.verdict;
  const notices = async () =>
    (await comida().center.notices!({ accountId: LAIA, sessionId: 's' })).map(({ id }) => id);

  test('se le dice también al restaurante que no contestó a tiempo', async () => {
    const { id } = await order();
    later(2 * HOUR);
    await comida().claims.report(MARTA, id, missing);
    later(25 * HOUR);
    expect(await comida().escalateClaims()).toBe(1);
    await comida().claims.answer('soporte', id, true);
    expect(await verdictOf(id)).toBe('devuelta');
    expect(await notices()).toContain(`comida.verdict:${id}`);
  });

  test('y a quien no podía entrar a contestar', async () => {
    const { id } = await order();
    later(2 * HOUR);
    env.inactive.add(LAIA);
    await comida().claims.report(MARTA, id, missing);
    await comida().claims.answer('soporte', id, true);
    expect(await verdictOf(id)).toBe('devuelta');
  });
});

test('Lo ya liquidado no sale entre lo denegado que se puede corregir (R8B-06)', async () => {
  env.wallet.balances.set(LAIA, 0);
  const { id } = await order();
  later(2 * HOUR);
  await comida().claims.report(MARTA, id, missing);
  await comida().owners.answerClaim(LAIA, id, { refund: false, answer: 'Se entregó' });
  await comida().claims.answer('soporte', id, false, { answer: 'Consta entregado' });
  expect(await comida().claims.list('denegada')).toHaveLength(1);
  later(48 * HOUR);
  await comida().settlements.settle(LAIA, env.venueId);
  expect(await comida().claims.list('denegada')).toEqual([]);
});

test('Lo que se gana con un pedido es lo mismo contado en la base (R8B-06)', async () => {
  const { id } = await order();
  const db = drizzle({ client: env.client, schema });
  const mine = eq(schema.orders.id, id);
  const cancelledAt = new Date();
  const key = uuidv7();
  const cases: [Partial<typeof schema.orders.$inferInsert>, number, number][] = [
    [{}, 1000, FEE],
    [{ refundCents: 400 }, 600, FEE],
    [{ refundCents: 1000 + FEE }, 0, 0],
    [{ cancelledAt, refundCents: FEE }, 1000, 0],
    [{ cancelledAt, refundCents: 1000 + FEE }, 0, 0],
    [{ cancelledAt, feeKept: true, refundCents: 1000 }, 0, FEE],
    [{ cancelledAt, feeKept: true, refundCents: 0 }, 1000, FEE],
    [{ cancelledAt, feeKept: true, refundCents: 1000, feeRefundKey: key }, 0, 0],
    [{ cancelledAt, feeKept: true, refundCents: 0, feeRefundKey: key }, 1000, 0],
  ];
  const clean = { cancelledAt: null, feeKept: false, refundCents: 0, feeRefundKey: null };
  for (const [change, earned, delivery] of cases) {
    await db
      .update(schema.orders)
      .set({ ...clean, ...change })
      .where(mine);
    const [row] = await db
      .select({ order: schema.orders, earned: EARNED, delivery: DELIVERY })
      .from(schema.orders)
      .where(mine);
    expect([earnedCents(row!.order), deliveryCents(row!.order)]).toEqual([earned, delivery]);
    expect([Number(row!.earned), Number(row!.delivery)]).toEqual([earned, delivery]);
  }
});

test('Una espera que ya no se enseña no gasta el tope (R8B-04)', async () => {
  const today = '2026-12-21';
  await comida().owners.setVenue(LAIA, env.venueId, { ...env.house, seats: 2 });
  const times = ['14:00', '16:00', '18:00', '20:00', '22:00', '23:30'];
  const at = (time: string) => ({ restaurantId: env.venueId, date: today, time, partySize: 2 });
  for (const time of times)
    await env.client.query(
      `insert into comida.reservations (id, owner_id, restaurant_id, day, minutes, party_size, occasion, notes, created_at)
       values (gen_random_uuid(), gen_random_uuid(), $1, $2, $3, 2, 'ninguna', '', now())`,
      [env.venueId, today, Number(time.slice(0, 2)) * 60 + Number(time.slice(3))],
    );
  for (const time of times.slice(0, WAITLIST_MAX)) await comida().waitlist.join(MARTA, at(time));
  await expect(comida().waitlist.join(MARTA, at('23:30'))).rejects.toMatchObject({
    code: 'RESERVATIONS_LIMIT',
  });
  // Un cuarto de hora antes ya no se puede pedir mesa a las 14:00.
  later(45 * MINUTE);
  expect(await comida().waitlist.list(MARTA)).toHaveLength(WAITLIST_MAX - 1);
  expect(await comida().waitlist.join(MARTA, at('23:30'))).toHaveLength(WAITLIST_MAX);
});

test('El primer día con mesas sale entero aunque pase del máximo del panel (R8B-06)', async () => {
  await env.client.query(
    `insert into comida.reservations (id, owner_id, restaurant_id, day, minutes, party_size, occasion, notes, created_at)
     select gen_random_uuid(), gen_random_uuid(), $1, day, 780, 2, 'ninguna', '', now()
     from unnest(array['2026-12-22', '2026-12-23']) as day, generate_series(1, 210)`,
    [env.venueId],
  );
  const { reservations } = await comida().panel.of(LAIA, env.venueId);
  expect(reservations).toHaveLength(210);
  expect(new Set(reservations.map(({ date }) => date))).toEqual(new Set(['2026-12-22']));
});

test('Cerrar un local no toca la reseña que retiró moderación (R8B-06)', async () => {
  await order();
  later(3 * 24 * HOUR);
  await comida().reviews.save(MARTA, env.venueId, { stars: 1, text: 'Un insulto' });
  await env.client.query('update comida.reviews set removed_at = now()');
  env.wallet.balances.set(LAIA, 0);
  await comida().settlements.settle(LAIA, env.venueId);
  await comida().closeVenue(LAIA, env.venueId);
  const { rows } = await env.client.query('select text, deleted_at from comida.reviews');
  expect(rows).toEqual([{ text: 'Un insulto', deleted_at: null }]);
});

test('En pausa no se dice a qué hora abre, y sin mesas no se anuncia su descuento (R8B-06)', async () => {
  const card = async () =>
    (await comida().restaurants.list({}, MARTA)).find(({ id }) => id === env.venueId);
  await comida().owners.setBookingDiscount(LAIA, env.venueId, 20);
  expect(await card()).toMatchObject({ bookingDiscountPercent: 20 });
  await comida().owners.setVenue(LAIA, env.venueId, {
    ...env.house,
    seats: 0,
    opensAt: '20:00',
    closesAt: '23:00',
  });
  expect(await card()).toMatchObject({ bookingDiscountPercent: 0, opensAt: '20:00' });
  await comida().owners.setPaused(LAIA, env.venueId, true);
  expect(await card()).not.toHaveProperty('opensAt');
});

describe('Dos locales que no se distinguen (R9A-05)', () => {
  const taken = { code: 'VENUE_EXISTS' };

  test('nadie abre otro con el nombre y la dirección de uno abierto, ni cambia el suyo para serlo', async () => {
    const { owners } = comida();
    const copy = {
      ...env.house,
      name: `  ${env.house.name.toUpperCase()}`.trim(),
      address: `${env.house.address}.`,
    };
    await expect(owners.create(POL, copy)).rejects.toMatchObject(taken);
    const other = await owners.create(POL, { ...env.house, address: 'Carrer de la Pau 9' });
    await expect(owners.setVenue(POL, other.id, copy)).rejects.toMatchObject(taken);
    // El propio se sigue pudiendo corregir.
    await owners.setVenue(LAIA, env.venueId, { ...env.house, seats: 12 });
  });

  test('un impostor retirado no le quita el sitio al de verdad (R10A-02)', async () => {
    await env.client.query('update comida.restaurants set removed_at = now() where id = $1', [
      env.venueId,
    ]);
    await comida().owners.create(POL, env.house);
  });

  test('el número de la calle no se junta con el piso, y un emoji no es otro (R10A-03)', async () => {
    const { owners } = comida();
    await owners.create(POL, { ...env.house, name: '🍕🍕', address: 'Carrer Major 1, 2' });
    await owners.create(MARTA, { ...env.house, name: '🍕🍕', address: 'Carrer Major 12' });
    await owners.create(MARTA, { ...env.house, name: '🍣🍣', address: 'Carrer Major 1, 2' });
  });

  test('si solo comparten el nombre, la lista dice dónde está cada uno', async () => {
    const address = 'Carrer de la Pau 9';
    const other = await comida().owners.create(POL, { ...env.house, address });
    await env.client.query(
      `insert into comida.dishes select gen_random_uuid(), $1, section, name, description, price_cents, allergens, traces, diets, position, available from comida.dishes where restaurant_id = $2`,
      [other.id, env.venueId],
    );
    const found = await comida().restaurants.list({ q: env.house.name }, MARTA);
    expect(found.map(({ where }) => where).sort()).toEqual([address, env.house.address].sort());
    const [alone] = await comida().restaurants.list({ q: 'forno' }, MARTA);
    expect(alone).not.toHaveProperty('where');
  });
});

test('La ficha dice si el local es de quien la mira, y el pedido, si ya tiene su reseña (R9A-02, R9A-04)', async () => {
  expect(await comida().restaurants.get(env.venueId, LAIA)).toMatchObject({ mine: true });
  expect(await comida().restaurants.get(env.venueId, MARTA)).not.toHaveProperty('mine');
  const { id } = await order();
  later(2 * HOUR);
  expect(await comida().orders.get(MARTA, id)).not.toHaveProperty('reviewed');
  await comida().reviews.save(MARTA, env.venueId, { stars: 5, text: '' });
  expect(await comida().orders.get(MARTA, id)).toMatchObject({ reviewed: true });
  await comida().reviews.remove(MARTA, env.venueId);
  expect(await comida().orders.get(MARTA, id)).not.toHaveProperty('reviewed');
});

test('Los cobros anteriores a los 50 últimos se piden por páginas (R9B-02)', async () => {
  await env.client.query(
    `insert into comida.settlements (id, restaurant_id, payee_id, orders, gross_cents, commission_cents, net_cents, payout_id, created_at)
     select ('01900000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, $2, 1, 1000, 100, 900, gen_random_uuid(), now()
     from generate_series(1, 53) n`,
    [env.venueId, LAIA],
  );
  const first = await comida().settlements.list(LAIA, env.venueId);
  expect(first.settlements).toHaveLength(50);
  const rest = await comida().settlements.list(LAIA, env.venueId, first.next);
  expect(rest.settlements).toHaveLength(3);
  expect(rest).not.toHaveProperty('next');
});

test('un segundo envío del mismo pago que llega justo al acabar el primero no lo devuelve después (R10A-01)', async () => {
  const input = {
    restaurantId: env.venueId,
    mode: 'recoger' as const,
    items: [{ dishId: env.stewId, quantity: 1, note: '' }],
    address: '',
    instructions: '',
    contactless: false,
    expectedTotalCents: 1000,
    idempotencyKey: uuidv7(),
  };
  // El segundo ya ha mirado que no hay pedido; mientras lee la carta, el primero termina.
  const service = (
    comida().orders as unknown as {
      restaurants: { dishRows: (...args: unknown[]) => Promise<unknown> };
    }
  ).restaurants;
  const dishRows = service.dishRows.bind(service);
  let first: { id: string } | undefined;
  jest.spyOn(service, 'dishRows').mockImplementationOnce(async (...args: unknown[]) => {
    first = await comida().orders.create(MARTA, input);
    return dishRows(...args);
  });
  const second = await comida().orders.create(MARTA, input);
  expect(second.id).toBe(first!.id);
  const left = () => env.client.query('select 1 from comida.order_intents');
  expect((await left()).rows).toEqual([]);
  // Lo mismo si el intento se quedó escrito antes de este arreglo.
  await env.client.query(
    "insert into comida.order_intents (id, owner_id, idempotency_key, created_at, voided_at) values ($1, $2, $3, now() - interval '10 years', now() - interval '10 years')",
    [uuidv7(), MARTA, input.idempotencyKey],
  );
  later(HOUR);
  await comida().settleIntents();
  expect(env.wallet.balance(MARTA)).toBe(100_000 - 1000);
  expect((await left()).rows).toEqual([]);
});
