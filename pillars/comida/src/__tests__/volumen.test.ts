import { uuidv7 } from '@lumen/crypto';
import { setupVenue } from '../testing';

/** Un restaurante con mucho trabajo: nada se corta ni se desordena sin decirlo (ronda 6, R6A). */

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const POL = '01900000-0000-7000-8000-000000000003';
const MINUTE = 60_000;

let env: Awaited<ReturnType<typeof setupVenue>>;
const comida = () => env.comida;
const panel = () => comida().owners.panel(LAIA, env.venueId);

beforeEach(async () => {
  env = await setupVenue(LAIA, { deliveryFeeCents: 0, priceCents: 1000 });
  env.wallet.balances.set(MARTA, 500_000);
});
afterEach(() => env.close());

const order = async () => {
  env.clock.offsetMs += 1000;
  const { id } = await comida().orders.create(MARTA, {
    restaurantId: env.venueId,
    mode: 'domicilio',
    items: [{ dishId: env.stewId, quantity: 1, note: '' }],
    address: 'Carrer Major 14',
    instructions: '',
    contactless: false,
    expectedTotalCents: 1000,
    idempotencyKey: uuidv7(),
  });
  return id;
};
const orders = async (total: number) => {
  const ids: string[] = [];
  while (ids.length < total) ids.push(await order());
  return ids;
};
const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);

test('Cocina empieza por lo que hay que preparar, no por lo que ya ha salido (R6A-01)', async () => {
  const gone = await order();
  env.clock.offsetMs += 25 * MINUTE;
  const cooking = await orders(2);
  const shown = (await panel()).orders;
  expect(ids(shown)).toEqual([...cooking, gone]);
  expect(shown.map(({ canReject }) => canReject)).toEqual([true, true, false]);
});

test('Las mesas no se cortan a mitad de un día, y las demás se piden por día (R6A-02)', async () => {
  await env.client.query(
    `insert into comida.reservations (id, owner_id, restaurant_id, day, minutes, party_size, occasion, notes, created_at)
     select gen_random_uuid(), gen_random_uuid(), $1, day, 780, 2, 'ninguna', '', now()
     from unnest(array['2026-12-22', '2026-12-23', '2026-12-24']) as day, generate_series(1, 90)`,
    [env.venueId],
  );
  const { bookingDays, reservations } = await panel();
  expect(bookingDays).toEqual(
    ['2026-12-22', '2026-12-23', '2026-12-24'].map((date) => ({ date, tables: 90, people: 180 })),
  );
  expect(new Set(reservations.map(({ date }) => date))).toEqual(
    new Set(['2026-12-22', '2026-12-23']),
  );
  expect(reservations).toHaveLength(180);
  const last = await comida().owners.dayBookings(LAIA, env.venueId, '2026-12-24');
  expect(last.reservations).toHaveLength(90);
  await expect(comida().owners.dayBookings(POL, env.venueId, '2026-12-24')).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});

test('El dueño recorre todos sus pedidos por páginas, y nadie más (R6A-03)', async () => {
  const made = await orders(32);
  const first = await comida().owners.orders(LAIA, env.venueId);
  expect(ids(first.orders)).toEqual(made.slice(2).reverse());
  const second = await comida().owners.orders(LAIA, env.venueId, first.next);
  expect(ids(second.orders)).toEqual(made.slice(0, 2).reverse());
  expect(second).not.toHaveProperty('next');
  await expect(comida().owners.orders(POL, env.venueId)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});

test('Las reseñas siguen después de la página 1, y se ven las que faltan por contestar (R6A-04)', async () => {
  await env.client.query(
    `insert into comida.reviews (id, author_id, restaurant_id, stars, text, reply, updated_at)
     select gen_random_uuid(), gen_random_uuid(), $1, 1 + n % 5, 'Reseña ' || n,
       case when n > 3 then 'Gracias' end, timestamptz '2026-12-01' + n / 2 * interval '1 hour'
     from generate_series(1, 40) as n`,
    [env.venueId],
  );
  const list = (query = {}) => comida().reviews.list(env.venueId, LAIA, query);
  const first = await list();
  const second = await list({ before: first.next });
  expect(first.reviews).toHaveLength(30);
  expect(second.reviews).toHaveLength(10);
  expect(second).not.toHaveProperty('next');
  expect(new Set(ids([...first.reviews, ...second.reviews])).size).toBe(40);
  const pending = await list({ pending: '1' });
  expect(pending.reviews.map(({ text }) => text).sort()).toEqual([
    'Reseña 1',
    'Reseña 2',
    'Reseña 3',
  ]);
});

test('Soporte llega a la incidencia que acaba de denegar aunque haya muchas (R6A-07)', async () => {
  const [old, recent] = [await order(), await order()];
  env.clock.offsetMs += 90 * MINUTE;
  for (const id of [old, recent]) {
    await comida().orders.report(MARTA, id, { reason: 'no-llego', items: [], text: '' });
    await comida().owners.answerClaim(LAIA, id, { refund: false, answer: 'Se entregó' });
  }
  // La que se reclamó después se deniega antes.
  for (const id of [recent, old]) {
    env.clock.offsetMs += MINUTE;
    await comida().orders.answerClaim('soporte', id, false, { answer: 'Consta entregado' });
  }
  const denied = await comida().orders.claims('denegada');
  expect(denied.map(({ orderId }) => orderId)).toEqual([old, recent]);
  const [one] = await comida().orders.claims('denegada', { orderId: recent });
  expect(one!.orderId).toBe(recent);
  expect(await comida().orders.claims('soporte', { orderId: recent })).toEqual([]);
});

test('Con varios locales se ve en cuál hay trabajo (R6A-08)', async () => {
  env.clock.offsetMs += 1000;
  await comida().owners.create(LAIA, { ...env.house, name: 'Can Pol' });
  const claimed = await order();
  env.clock.offsetMs += 90 * MINUTE;
  await comida().orders.report(MARTA, claimed, { reason: 'no-llego', items: [], text: '' });
  await orders(2);
  const [busy, quiet] = await comida().owners.list(LAIA);
  expect(busy).toMatchObject({ toPrepare: 2, toAnswer: 1 });
  expect(quiet).not.toHaveProperty('toPrepare');
  expect(quiet).not.toHaveProperty('toAnswer');
});

test('Un local sin platos a la venta ni mesas no sale en la lista (R6B-08)', async () => {
  const listed = async () => ids(await comida().restaurants.list({}, MARTA)).includes(env.venueId);
  await comida().owners.setDishAvailable(LAIA, env.stewId, false);
  expect(await listed()).toBe(true);
  await comida().owners.setVenue(LAIA, env.venueId, { ...env.house, seats: 0 });
  expect(await listed()).toBe(false);
  // Tampoco en la portada (R7B-02).
  const { forYou } = await comida().home.modules(MARTA);
  expect(ids(forYou)).not.toContain(env.venueId);
  await comida().owners.setDishAvailable(LAIA, env.stewId, true);
  expect(await listed()).toBe(true);
});

test('Las horas libres dicen cuántas plazas tiene el local (R6B-05)', async () => {
  const { seats } = await comida().reservations.availability(env.venueId, '2026-12-22', 2);
  expect(seats).toBe(60);
});

test('El restaurante sabe qué decidió LUMEN, y se le avisa una semana (R7A-03)', async () => {
  const [refunded, denied, own] = [await order(), await order(), await order()];
  env.clock.offsetMs += 90 * MINUTE;
  for (const id of [refunded, denied, own])
    await comida().orders.report(MARTA, id, { reason: 'no-llego', items: [], text: 'Esperé' });
  await comida().owners.answerClaim(LAIA, own, { refund: true });
  for (const id of [refunded, denied])
    await comida().owners.answerClaim(LAIA, id, { refund: false, answer: 'Se entregó' });
  await comida().orders.answerClaim('soporte', refunded, true);
  await comida().orders.answerClaim('soporte', denied, false, { answer: 'Consta entregado' });
  const seen = new Map(
    (await comida().owners.orders(LAIA, env.venueId)).orders.map((o) => [o.id, o]),
  );
  const complaint = { reason: 'no-llego', text: 'Esperé' };
  expect(seen.get(refunded)).toMatchObject({ complaint, verdict: 'devuelta', returnedCents: 1000 });
  expect(seen.get(denied)).toMatchObject({ complaint, verdict: 'denegada' });
  // La que devolvió el propio restaurante no la decidió LUMEN.
  expect(seen.get(own)).toMatchObject({ complaint });
  expect(seen.get(own)).not.toHaveProperty('verdict');
  const verdicts = async () =>
    (await comida().center.notices!({ accountId: LAIA, sessionId: 's' })).filter(
      ({ kind }) => kind === 'comida.verdict',
    );
  expect((await verdicts()).map(({ id }) => id).sort()).toEqual(
    [refunded, denied].map((id) => `comida.verdict:${id}`).sort(),
  );
  expect((await verdicts())[0]!.ref).toBe(env.venueId);
  env.clock.offsetMs += 8 * 24 * 60 * MINUTE;
  expect(await verdicts()).toEqual([]);
});

test('Un pedido dice si su local sigue en LUMEN, y los cobros, de quién son (R7B-03, R7A-04)', async () => {
  const id = await order();
  expect(await comida().orders.get(MARTA, id)).toMatchObject({ venueListed: true });
  await env.client.query('update comida.restaurants set active = false where id = $1', [
    env.venueId,
  ]);
  expect(await comida().orders.get(MARTA, id)).not.toHaveProperty('venueListed');
  expect(await comida().settlements.list(LAIA, env.venueId)).toMatchObject({
    restaurantName: 'Casa Laia',
  });
});
