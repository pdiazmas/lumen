import {
  ALLERGENS,
  APPEAL_WINDOW_DAYS,
  LumenError,
  WAITLIST_MAX,
  type DishInput,
  type OrderCreate,
  type OrderIssueInput,
  type OwnedRestaurantInput,
  type Restaurant,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { FOOD_BUSINESS, setupComida } from '../testing';
import { localNow } from '../localtime';
import { isOpen } from '../restaurants';
import { earnedCents } from '../settlements';

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const AINA = '01900000-0000-7000-8000-000000000004';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** El restaurante de Laia y su plato. */
const LAIA_HOUSE = {
  name: 'Casa Laia',
  cuisine: 'catalana',
  priceLevel: 2,
  description: 'Cocina de mercado',
  address: 'Carrer de Baix 3',
  prepMinutes: 20,
  delivery: true,
  pickup: true,
  deliveryFeeCents: 150,
  opensAt: '00:00',
  closesAt: '00:00',
  seats: 20,
} satisfies OwnedRestaurantInput;
const STEW: DishInput = {
  section: 'Platos',
  name: 'Fricandó',
  description: 'Con setas',
  priceCents: 1200,
  allergens: ['gluten'],
  traces: [],
  diets: [],
};

let env: Awaited<ReturnType<typeof setupComida>>;
const comida = () => env.comida;
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};
const restaurant = async (name: string): Promise<Restaurant> => {
  const cards = await comida().restaurants.list({}, MARTA);
  return comida().restaurants.get(cards.find((card) => card.name === name)!.id, MARTA);
};
const dish = (place: Restaurant, name: string) =>
  place.sections.flatMap((section) => section.dishes).find((d) => d.name === name)!;
/** La devolución pendiente se hace al reintentar, una sola vez, y el saldo vuelve entero. */
const expectRefundRetried = async () => {
  expect(await comida().settleRefunds()).toBe(1);
  expect(await comida().settleRefunds()).toBe(0);
  expect(env.wallet.balance(MARTA)).toBe(10_000);
};
/** Dos arroces de montaña a domicilio en Can Segre: 29,00 € más 1,90 € de envío. */
const twoRices = async (change: Partial<OrderCreate> = {}): Promise<OrderCreate> => {
  const place = await restaurant('Can Segre');
  return {
    restaurantId: place.id,
    mode: 'domicilio',
    items: [{ dishId: dish(place, 'Arroz de montaña').id, quantity: 2, note: 'Sin butifarra' }],
    address: 'Carrer Major 14, 2n 1a',
    instructions: 'El timbre no funciona',
    contactless: true,
    expectedTotalCents: 3090,
    idempotencyKey: uuidv7(),
    ...change,
  };
};

/** Un arroz de montaña y una crema catalana: se puede reclamar solo una parte. */
const riceAndDessert = async (): Promise<OrderCreate> => {
  const place = await restaurant('Can Segre');
  const [rice, dessert] = [dish(place, 'Arroz de montaña'), dish(place, 'Crema catalana')];
  return twoRices({
    items: [rice, dessert].map(({ id }) => ({ dishId: id, quantity: 1, note: '' })),
    expectedTotalCents: rice.priceCents + dessert.priceCents + 190,
  });
};

beforeEach(async () => {
  env = await setupComida();
  env.wallet.balances.set(MARTA, 10_000);
});
afterEach(() => env.close());

describe('Restaurantes y carta (COM-02, COM-04, COM-23)', () => {
  test('la lista filtra por cocina, dieta, modo y texto, con los abiertos primero', async () => {
    const all = await comida().restaurants.list({}, MARTA);
    expect(all).toHaveLength(6);
    expect(all.every((card) => card.open)).toBe(true);
    const names = async (query: Parameters<ReturnType<typeof comida>['restaurants']['list']>[0]) =>
      (await comida().restaurants.list(query, MARTA)).map((card) => card.name);
    expect(await names({ cuisine: 'japonesa' })).toEqual(['Nori Sushi']);
    expect(await names({ mode: 'domicilio' })).not.toContain('La Huerta de Lleida');
    expect(await names({ diet: 'vegano' })).toEqual([
      'Can Segre',
      'Nori Sushi',
      'Brasa 25',
      'Verd Viu',
      'Forno Ponent',
    ]);
    expect(await names({ q: 'arroz' })).toEqual(['Can Segre']);
    expect(await names({ q: 'nori' })).toEqual(['Nori Sushi']);
    // El local y uno de sus platos, o la dieta: cada palabra, donde sea.
    expect(await names({ q: 'forno margarita' })).toEqual(['Forno Ponent']);
    expect(await names({ q: 'nori vegano' })).toEqual(['Nori Sushi']);
    expect(await names({ q: 'nori margarita' })).toEqual([]);
    expect(await names({ q: 'pizza' })).toEqual(['Forno Ponent']);
    expect(await names({ q: 'CAN SEGRÉ' })).toEqual(['Can Segre']);
    expect(await names({ q: 'Japonés' })).toEqual(['Nori Sushi']);
    expect(await names({ q: '100%' })).toEqual([]);
    // Buscar el principio de una dieta encuentra lo mismo que su filtro.
    expect(await names({ q: 'vegan' })).toEqual(await names({ diet: 'vegano' }));
    // De madrugada solo quedan los que no cierran, y los cerrados van al final.
    later(15 * HOUR);
    const night = await comida().restaurants.list({}, MARTA);
    expect(night.filter((card) => card.open).map((card) => card.name)).toEqual([
      'Verd Viu',
      'Forno Ponent',
    ]);
    expect(night.at(-1)!.open).toBe(false);
  });

  test('el horario entiende los cierres pasada la medianoche', () => {
    const at = (time: string) => localNow(new Date(`2026-12-21T${time}:00+01:00`));
    const late = { opensAt: 13 * 60, closesAt: 30 };
    expect(isOpen(late, at('23:50'))).toBe(true);
    expect(isOpen(late, at('00:20'))).toBe(true);
    expect(isOpen(late, at('00:30'))).toBe(false);
    expect(isOpen(late, at('12:59'))).toBe(false);
    expect(isOpen({ opensAt: 12 * 60, closesAt: 23 * 60 }, at('23:00'))).toBe(false);
  });

  test('la ficha trae la carta por secciones y cada plato declara sus alérgenos', async () => {
    const place = await restaurant('Can Segre');
    expect(place).toMatchObject({ cuisine: 'catalana', priceLevel: 2, closesAt: '23:30' });
    expect(place.sections.map((section) => section.name)).toEqual([
      'Arroces',
      'Para compartir',
      'Postres',
    ]);
    expect(dish(place, 'Arroz de montaña')).toMatchObject({
      priceCents: 1450,
      allergens: ['sulfitos', 'apio'],
      traces: ['gluten'],
    });
    for (const card of await comida().restaurants.list({}, MARTA)) {
      const { sections } = await comida().restaurants.get(card.id, MARTA);
      for (const item of sections.flatMap((section) => section.dishes)) {
        expect(Array.isArray(item.allergens)).toBe(true);
        expect(item.allergens.every((a) => ALLERGENS.includes(a))).toBe(true);
      }
    }
    await expect(comida().restaurants.get(MARTA, MARTA)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Pedidos (COM-10, COM-11, COM-24)', () => {
  test('el servidor pone los precios, cobra una sola vez y guarda el pedido', async () => {
    const input = await twoRices();
    const order = await comida().orders.create(MARTA, input);
    expect(order).toMatchObject({
      restaurantName: 'Can Segre',
      status: 'recibido',
      subtotalCents: 2900,
      deliveryFeeCents: 190,
      totalCents: 3090,
      address: 'Carrer Major 14, 2n 1a',
      items: [{ name: 'Arroz de montaña', quantity: 2, unitPriceCents: 1450 }],
    });
    expect((await comida().orders.create(MARTA, input)).id).toBe(order.id);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    expect(await comida().orders.list(MARTA)).toHaveLength(1);
    await expect(comida().orders.get(LAIA, order.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('para recoger no hay envío ni dirección', async () => {
    const order = await comida().orders.create(
      MARTA,
      await twoRices({ mode: 'recoger', expectedTotalCents: 2900 }),
    );
    expect(order).toMatchObject({ deliveryFeeCents: 0, totalCents: 2900, address: '' });
    expect(order.etaAt).toBe(order.readyAt);
  });

  test('no se pide con el total desfasado, platos de otro sitio, cerrado ni sin saldo', async () => {
    const stale = await twoRices({ expectedTotalCents: 3000 });
    await expect(comida().orders.create(MARTA, stale)).rejects.toMatchObject({ code: 'CONFLICT' });
    const sushi = await restaurant('Nori Sushi');
    const mixed = await twoRices({
      items: [{ dishId: dish(sushi, 'Maki de pepino').id, quantity: 1, note: '' }],
    });
    await expect(comida().orders.create(MARTA, mixed)).rejects.toMatchObject({ code: 'CONFLICT' });
    const huerta = await restaurant('La Huerta de Lleida');
    const noDelivery = await twoRices({
      restaurantId: huerta.id,
      items: [{ dishId: dish(huerta, 'Lubina a la sal').id, quantity: 1, note: '' }],
      expectedTotalCents: 2250,
    });
    await expect(comida().orders.create(MARTA, noDelivery)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(comida().orders.create(LAIA, await twoRices())).rejects.toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    });
    // Un «no» de Banco no deja nada a medias: puede irse sin esperar al repaso.
    await comida().assertSettled(LAIA);
    later(15 * HOUR);
    await expect(comida().orders.create(MARTA, await twoRices())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(env.wallet.balance(MARTA)).toBe(10_000);
    expect(await comida().orders.list(MARTA)).toEqual([]);
  });

  test('si el pedido no se puede guardar, el cobro se devuelve', async () => {
    const input = await twoRices();
    await env.client.query('alter table comida.order_items add column roto text not null');
    await expect(comida().orders.create(MARTA, input)).rejects.toBeDefined();
    expect(env.wallet.balance(MARTA)).toBe(10_000);
  });
});

describe('Seguimiento y cancelación (COM-12, COM-38)', () => {
  test('el reparto solo se sigue mientras el pedido está en camino (COM-34)', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    const courier = async () => (await comida().orders.get(MARTA, order.id)).courier;
    expect(await courier()).toBeNull();
    later(23 * MINUTE);
    expect((await courier())!.progress).toBeCloseTo(1 / 15);
    later(12 * MINUTE);
    expect((await courier())!.progress).toBeCloseTo(13 / 15);
    later(3 * MINUTE);
    expect(await courier()).toBeNull();
  });

  test('el pedido avanza: recibido, en cocina, en camino y entregado', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    const status = async () => (await comida().orders.get(MARTA, order.id)).status;
    expect(await status()).toBe('recibido');
    later(2 * MINUTE);
    expect(await status()).toBe('en-cocina');
    later(20 * MINUTE);
    expect(await status()).toBe('en-camino');
    later(15 * MINUTE);
    expect(await status()).toBe('entregado');
    const pickup = await comida().orders.create(
      MARTA,
      await twoRices({ mode: 'recoger', expectedTotalCents: 2900 }),
    );
    later(22 * MINUTE);
    expect((await comida().orders.get(MARTA, pickup.id)).status).toBe('listo');
    later(30 * MINUTE);
    expect((await comida().orders.get(MARTA, pickup.id)).status).toBe('entregado');
  });

  test('cancelar es gratis hasta que el restaurante acepta, y se devuelve una sola vez', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    expect(order.cancellation).toEqual({ allowed: true, refundCents: 3090 });
    await expect(comida().orders.cancel(LAIA, order.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const cancelled = await comida().orders.cancel(MARTA, order.id);
    expect(cancelled).toMatchObject({ status: 'cancelado', refundedCents: 3090 });
    await comida().orders.cancel(MARTA, order.id);
    expect(env.wallet.balance(MARTA)).toBe(10_000);
  });

  test('con la comida en cocina solo vuelve el envío; después ya no se cancela', async () => {
    const cooking = await comida().orders.create(MARTA, await twoRices());
    later(3 * MINUTE);
    expect((await comida().orders.get(MARTA, cooking.id)).cancellation).toEqual({
      allowed: true,
      refundCents: 190,
    });
    await comida().orders.cancel(MARTA, cooking.id);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 2900);
    const onItsWay = await comida().orders.create(MARTA, await twoRices());
    later(25 * MINUTE);
    await expect(comida().orders.cancel(MARTA, onItsWay.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('si la cartera falla al devolver, la devolución se reintenta sin duplicarse', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    env.wallet.failNextRefund = true;
    expect((await comida().orders.cancel(MARTA, order.id)).status).toBe('cancelado');
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    await expectRefundRetried();
  });
});

describe('Direcciones, copia de datos y baja (COM-33, NUC-13, NUC-14)', () => {
  const home = {
    label: 'Casa',
    line: 'Carrer Major 14, 2n 1a',
    instructions: 'Dejar en la puerta',
    contactless: true,
  };

  test('las direcciones son de cada persona y tienen un tope', async () => {
    const saved = await comida().addresses.add(MARTA, home);
    expect(await comida().addresses.list(MARTA)).toEqual([saved]);
    expect(await comida().addresses.list(LAIA)).toEqual([]);
    await comida().addresses.remove(LAIA, saved.id);
    expect(await comida().addresses.list(MARTA)).toHaveLength(1);
    // Guardar la misma otra vez es un reintento.
    expect((await comida().addresses.add(MARTA, home)).id).toBe(saved.id);
    await comida().addresses.remove(MARTA, saved.id);
    const place = (i: number) => ({ ...home, label: `Casa ${i}` });
    for (let i = 0; i < 10; i++) await comida().addresses.add(MARTA, place(i));
    await expect(comida().addresses.add(MARTA, home)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('la copia trae direcciones y pedidos; la baja borra lo personal y deja el ticket', async () => {
    expect(await comida().exportAccount(MARTA)).toBeNull();
    await comida().addresses.add(MARTA, home);
    const order = await comida().orders.create(MARTA, await twoRices());
    expect(await comida().exportAccount(MARTA)).toMatchObject({
      addresses: [{ label: 'Casa' }],
      orders: [{ id: order.id }],
    });
    await comida().purgeAccount(MARTA);
    await comida().purgeAccount(LAIA);
    expect(await comida().addresses.list(MARTA)).toEqual([]);
    expect(await comida().orders.get(MARTA, order.id)).toMatchObject({
      address: '',
      instructions: '',
      totalCents: 3090,
      items: [{ note: '' }],
    });
  });

  test('los pedidos anteriores se piden por partes, sin repetir ninguno (R3B-11)', async () => {
    env.wallet.balances.set(MARTA, 100_000);
    const placed: string[] = [];
    for (let i = 0; i < 3; i++) {
      placed.unshift((await comida().orders.create(MARTA, await twoRices())).id);
      later(MINUTE);
    }
    const ids = async (max: number, before?: string) =>
      (await comida().orders.list(MARTA, max, before)).map((order) => order.id);
    expect(await ids(2)).toEqual(placed.slice(0, 2));
    expect(await ids(2, placed[1])).toEqual(placed.slice(2));
    expect(await ids(2, placed[2])).toEqual([]);
  });

  test('un plato retirado de la carta no se puede repetir', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    await env.client.query(
      "update comida.dishes set available = false where name like 'Arroz de m%'",
    );
    expect((await comida().orders.get(MARTA, order.id)).items[0]!.dishId).toBeNull();
  });
});

describe('Incidencias y reembolsos (COM-26)', () => {
  test('si falta un plato se devuelve lo que costaba, una sola vez y solo tras la entrega', async () => {
    const order = await comida().orders.create(MARTA, await riceAndDessert());
    const missing: OrderIssueInput = {
      reason: 'falta-algo',
      items: [0],
      text: 'Solo llegó un arroz',
    };
    await expect(comida().claims.report(MARTA, order.id, missing)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    later(2 * HOUR);
    expect((await comida().orders.get(MARTA, order.id)).canReport).toBe(true);
    await expect(comida().claims.report(LAIA, order.id, missing)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      comida().claims.report(MARTA, order.id, { ...missing, items: [7] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const reported = await comida().claims.report(MARTA, order.id, missing);
    expect(reported).toMatchObject({
      issue: { reason: 'falta-algo', refundCents: 1450 },
      refundedCents: 1450,
      canReport: false,
    });
    expect(env.wallet.balance(MARTA)).toBe(10_000 - order.totalCents + 1450);
    await expect(comida().claims.report(MARTA, order.id, missing)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  const NOT_ARRIVED: OrderIssueInput = { reason: 'no-llego', items: [], text: '' };

  test('si no llegó lo revisa el restaurante: al aceptarlo se devuelve todo (SEG-28)', async () => {
    const lost = await comida().orders.create(MARTA, await twoRices());
    later(2 * HOUR);
    const reported = await comida().claims.report(MARTA, lost.id, NOT_ARRIVED);
    expect(reported.issue).toMatchObject({ refundCents: 0, status: 'revision' });
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    const [claim] = await comida().claims.list('revision', { restaurantId: lost.restaurantId });
    expect(claim).toMatchObject({ orderId: lost.id, totalCents: 3090 });
    await expect(
      comida().claims.answer('revision', lost.id, true, { restaurantId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await comida().claims.answer('revision', lost.id, true, {
      restaurantId: lost.restaurantId,
    });
    const settled = await comida().orders.get(MARTA, lost.id);
    expect(settled.issue?.refundCents).toBe(3090);
    expect(settled.issue?.status).toBeUndefined();
    expect(env.wallet.balance(MARTA)).toBe(10_000);
    await expect(
      comida().claims.answer('revision', lost.id, true, { restaurantId: lost.restaurantId }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('se puede devolver solo una parte, con su motivo (COM-13)', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    later(2 * HOUR);
    await comida().claims.report(MARTA, order.id, NOT_ARRIVED);
    await comida().claims.answer('revision', order.id, false, { restaurantId: order.restaurantId });
    const answer = 'Llegó tarde, pero llegó: te devolvemos el envío.';
    await expect(
      comida().claims.answer('soporte', order.id, true, { answer, amountCents: 3090 }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await comida().claims.answer('soporte', order.id, true, { answer, amountCents: 500 });
    expect((await comida().orders.get(MARTA, order.id)).issue).toMatchObject({
      refundCents: 500,
      answer,
    });
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090 + 500);
  });

  test('si el restaurante no lo acepta o no contesta, decide soporte; pasado un día ya no se reclama', async () => {
    const refused = await comida().orders.create(MARTA, await twoRices());
    const ignored = await comida().orders.create(MARTA, await twoRices());
    later(2 * HOUR);
    await comida().claims.report(MARTA, refused.id, NOT_ARRIVED);
    await comida().claims.report(MARTA, ignored.id, NOT_ARRIVED);
    await comida().claims.answer('revision', refused.id, false, {
      restaurantId: refused.restaurantId,
    });
    expect(await comida().escalateClaims()).toBe(0);
    later(25 * HOUR);
    expect(await comida().escalateClaims()).toBe(1);
    expect(await comida().claims.list('soporte')).toMatchObject([
      { orderId: refused.id, rejectedAt: expect.any(String) },
      { orderId: ignored.id, rejectedAt: null },
    ]);

    // Con dinero por decidir no hay baja: la devolución no tendría a quién ir (RIN-02).
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject({ code: 'ORDERS_OPEN' });
    const answer = 'El repartidor tiene la firma de la entrega.';
    await comida().claims.answer('soporte', refused.id, false, { answer });
    await comida().claims.answer('soporte', ignored.id, true);
    expect((await comida().orders.get(MARTA, refused.id)).issue).toMatchObject({
      refundCents: 0,
      status: 'denegada',
      answer,
    });
    await comida().assertSettled(MARTA);
    // Quien reclamó se entera de que no se devuelve, y durante un mes (JOR-04).
    const notices = () => comida().center.notices!({ accountId: MARTA, sessionId: 's' });
    expect(await notices()).toMatchObject([{ kind: 'comida.denied', ref: refused.id }]);
    later(31 * 24 * HOUR);
    expect(await notices()).toEqual([]);
    expect((await comida().orders.get(MARTA, ignored.id)).issue?.refundCents).toBe(3090);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);

    const old = await comida().orders.create(MARTA, await twoRices());
    later(27 * HOUR);
    expect((await comida().orders.get(MARTA, old.id)).canReport).toBe(false);
  });

  test('lo que el restaurante explica a soporte va en su copia, no en la de quien reclamó (R3B-01)', async () => {
    const house = await comida().owners.create(LAIA, LAIA_HOUSE);
    const stew = await comida().owners.addDish(LAIA, house.id, STEW);
    const lost = await comida().orders.create(MARTA, {
      ...(await twoRices()),
      restaurantId: house.id,
      mode: 'recoger',
      items: [{ dishId: stew.id, quantity: 1, note: '' }],
      address: '',
      instructions: '',
      contactless: false,
      expectedTotalCents: STEW.priceCents,
    });
    later(2 * HOUR);
    await comida().claims.report(MARTA, lost.id, NOT_ARRIVED);
    const answer = 'Se lo llevó a las nueve.';
    await comida().claims.answer('revision', lost.id, false, {
      restaurantId: house.id,
      answer,
    });
    expect(JSON.stringify(await comida().exportAccount(MARTA))).not.toContain(answer);
    const copy = () => comida().exportAccount(LAIA);
    expect(await copy()).toMatchObject({ claimAnswers: [{ orderId: lost.id, answer }] });
    // Se borra con la baja de cualquiera de las dos partes.
    await comida().purgeAccount(MARTA);
    expect(await copy()).toMatchObject({ claimAnswers: [] });
  });

  test('un intento anulado que ya se devolvió con otra clave no se reintenta para siempre (R3B-04)', async () => {
    env.wallet.loseNextChargeReply = true;
    await expect(comida().orders.create(MARTA, await twoRices())).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    later(11 * MINUTE);
    jest.spyOn(env.wallet, 'refund').mockRejectedValueOnce(new LumenError('CONFLICT'));
    expect(await comida().settleIntents()).toBe(1);
    expect(await comida().settleIntents()).toBe(0);
  });

  test('un cobro que se queda sin pedido se devuelve solo, una vez (EST-40)', async () => {
    env.wallet.loseNextChargeReply = true;
    await expect(comida().orders.create(MARTA, await twoRices())).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    // Recién cobrado puede estar aún en marcha: no se toca.
    expect(await comida().settleIntents()).toBe(0);
    later(11 * MINUTE);
    expect(await comida().settleIntents()).toBe(1);
    expect(await comida().settleIntents()).toBe(0);
    expect(env.wallet.balance(MARTA)).toBe(10_000);
  });

  test('mientras un cobro sigue en marcha no se dice que no hay pedido (R10A-04)', async () => {
    env.wallet.loseNextChargeReply = true;
    const input = await twoRices();
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'INTERNAL' });
    const placed = () => comida().orders.placedWith(MARTA, input.idempotencyKey);
    await expect(placed()).rejects.toMatchObject({ code: 'CONFLICT' });
    later(2 * MINUTE);
    expect(await placed()).toEqual([]);
    const order = await comida().orders.create(MARTA, input);
    expect(await placed()).toEqual([order.id]);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
  });

  test('una devolución que sigue fallando se dice, sin frenar las demás (OPE-01)', async () => {
    for (let i = 0; i < 2; i++) {
      env.wallet.failNextRefund = true;
      const order = await comida().orders.create(MARTA, await twoRices());
      await comida().orders.cancel(MARTA, order.id);
    }
    env.wallet.failNextRefund = true;
    await expect(comida().settleRefunds()).rejects.toThrow('Han fallado 1 de 2');
    await expectRefundRetried();
  });

  test('repetir un pedido cuyo cobro se quedó a medias lo termina sin cobrar otra vez (EST-40)', async () => {
    const input = await twoRices();
    env.wallet.loseNextChargeReply = true;
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'INTERNAL' });
    const order = await comida().orders.create(MARTA, input);
    expect(order.totalCents).toBe(3090);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    later(11 * MINUTE);
    expect(await comida().settleIntents()).toBe(0);
  });

  test('un cobro que ya se está devolviendo no puede acabar además en un pedido (R4A-03)', async () => {
    const input = await twoRices();
    env.wallet.loseNextChargeReply = true;
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'INTERNAL' });
    later(11 * MINUTE);
    // La devolución se queda a medias: el intento sigue anulado y repetir el pedido no lo aprovecha.
    env.wallet.failNextRefund = true;
    await expect(comida().settleIntents()).rejects.toThrow();
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await comida().settleIntents()).toBe(1);
    expect(env.wallet.balance(MARTA)).toBe(10_000);
    expect(await comida().orders.list(MARTA)).toEqual([]);
  });

  test('el mismo pedido dos veces a la vez cobra y se guarda una sola vez', async () => {
    const input = await twoRices();
    const both = await Promise.all([
      comida().orders.create(MARTA, input),
      comida().orders.create(MARTA, input),
    ]);
    expect(both[0].id).toBe(both[1].id);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    later(11 * MINUTE);
    expect(await comida().settleIntents()).toBe(0);
  });

  test('si la cartera falla, el reembolso de la incidencia se reintenta', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    later(2 * HOUR);
    env.wallet.failNextRefund = true;
    await comida().claims.report(MARTA, order.id, NOT_ARRIVED);
    // La respuesta queda dada aunque el dinero tarde: contestar otra vez no es la salida (PAN-10).
    await comida().claims.answer('revision', order.id, true, {
      restaurantId: order.restaurantId,
    });
    expect(env.wallet.balance(MARTA)).toBeLessThan(10_000);
    await expectRefundRetried();
  });
});

describe('Favoritos y reseñas verificadas (COM-06, COM-07)', () => {
  test('la copia trae también los favoritos que ya han cerrado (R3B-08)', async () => {
    const house = await comida().owners.create(LAIA, LAIA_HOUSE);
    await comida().owners.addDish(LAIA, house.id, STEW);
    await comida().restaurants.setFavorite(MARTA, house.id, true);
    await comida().purgeAccount(LAIA);
    expect(await comida().restaurants.favorites(MARTA)).toEqual([]);
    expect(await comida().exportAccount(MARTA)).toMatchObject({ favorites: ['Casa Laia'] });
  });

  test('cada persona guarda sus favoritos', async () => {
    const place = await restaurant('Nori Sushi');
    await comida().restaurants.setFavorite(MARTA, place.id, true);
    await comida().restaurants.setFavorite(MARTA, place.id, true);
    expect((await comida().restaurants.favorites(MARTA)).map((card) => card.name)).toEqual([
      'Nori Sushi',
    ]);
    expect((await comida().restaurants.get(place.id, MARTA)).favorite).toBe(true);
    expect((await comida().restaurants.get(place.id, LAIA)).favorite).toBe(false);
    await comida().restaurants.setFavorite(MARTA, place.id, false);
    expect(await comida().restaurants.favorites(MARTA)).toEqual([]);
  });

  test('solo reseña quien ha recibido un pedido; una reseña por persona, que se puede cambiar', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    const id = order.restaurantId;
    const good = { stars: 5, text: 'El arroz, de diez.' };
    expect((await comida().reviews.list(id, MARTA)).canReview).toBe(false);
    await expect(comida().reviews.save(MARTA, id, good)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    later(2 * HOUR);
    await expect(comida().reviews.save(LAIA, id, good)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await comida().reviews.save(MARTA, id, good);
    const changed = await comida().reviews.save(MARTA, id, { stars: 4, text: 'Bien.' });
    expect(changed).toMatchObject({
      rating: { average: 4, count: 1 },
      reviews: [{ stars: 4, text: 'Bien.', mine: true }],
      canReview: true,
    });
    expect((await comida().reviews.list(id, LAIA)).reviews[0]!.mine).toBe(false);
    expect((await comida().restaurants.get(id, LAIA)).rating).toEqual({ average: 4, count: 1 });
    // Retirada por moderación no la ve nadie, no cuenta y no se puede poner otra en su lugar (MED-07).
    const review = changed.reviews[0]!.id;
    const { moderation, reviews } = comida();
    expect(await moderation.ownerOf('resena', review)).toEqual({ accountId: MARTA });
    expect(await moderation.ownerOf('cuenta', id)).toEqual({ accountId: null });
    await expect(moderation.reported('resena', MARTA, review)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await moderation.remove('resena', review);
    await reviews.remove(MARTA, id);
    expect(await reviews.list(id, MARTA)).toEqual({ rating: null, reviews: [], canReview: false });
    await expect(reviews.save(MARTA, id, good)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await moderation.evidence('resena', review, [])).text).toBe('Bien.');
    await moderation.restore('resena', review);
    expect(await reviews.list(id, MARTA)).toEqual(changed);
    // Borrarla y escribir otra no la libra de lo denunciado: sigue siendo la misma (REP9-04).
    await reviews.remove(MARTA, id);
    expect(await reviews.list(id, MARTA)).toEqual({ rating: null, reviews: [], canReview: true });
    expect((await moderation.evidence('resena', review, [])).text).toBeNull();
    await expect(moderation.reported('resena', LAIA, review)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await reviews.save(MARTA, id, good)).reviews).toMatchObject([{ id: review, stars: 5 }]);
    // Borrada del todo, a los seis meses no queda ni la fila (RED10-09).
    await reviews.remove(MARTA, id);
    later((APPEAL_WINDOW_DAYS - 1) * 24 * HOUR);
    await comida().purgeExpired();
    expect(await moderation.ownerOf('resena', review)).not.toBeNull();
    later(2 * 24 * HOUR);
    await comida().purgeExpired();
    expect(await moderation.ownerOf('resena', review)).toBeNull();
    await reviews.save(MARTA, id, good);
    await comida().purgeAccount(MARTA);
    expect((await comida().restaurants.get(id, LAIA)).rating).toBeNull();
  });
});

describe('Listas de restaurantes (COM-07)', () => {
  test('una lista propia guarda locales, se comparte por enlace y nadie más la toca', async () => {
    const place = await restaurant('Can Segre');
    const [list] = await comida().lists.create(MARTA, 'Para cenar');
    await comida().lists.setItem(MARTA, list!.id, place.id, true);
    await comida().lists.setItem(MARTA, list!.id, place.id, true);
    expect(await comida().lists.list(MARTA)).toEqual([
      { id: list!.id, name: 'Para cenar', shared: false, restaurantIds: [place.id] },
    ]);
    // Sin compartir, para el resto no existe; y ni compartida se deja cambiar.
    await expect(comida().lists.get(LAIA, list!.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await comida().lists.setShared(MARTA, list!.id, true);
    const seen = await comida().lists.get(LAIA, list!.id);
    expect(seen).toMatchObject({ name: 'Para cenar', mine: false, shared: true });
    expect(seen.restaurants.map((r) => r.name)).toEqual(['Can Segre']);
    for (const change of [
      () => comida().lists.setItem(LAIA, list!.id, place.id, false),
      () => comida().lists.setShared(LAIA, list!.id, false),
      () => comida().lists.remove(LAIA, list!.id),
    ])
      await expect(change()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await comida().lists.list(LAIA)).toEqual([]);
    // Al darse de baja, la lista y su enlace desaparecen.
    await comida().purgeAccount(MARTA);
    await expect(comida().lists.get(LAIA, list!.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('Reservas de mesa (COM-18, COM-31, COM-32)', () => {
  const TOMORROW = '2026-12-22';
  const book = async (who: string, change: Record<string, unknown> = {}) => {
    const place = await restaurant('Can Segre');
    return comida().reservations.create(who, {
      restaurantId: place.id,
      date: TOMORROW,
      time: '21:00',
      partySize: 4,
      occasion: 'cumpleanos',
      notes: 'Una persona celíaca',
      ...change,
    });
  };

  test('una mesa de siete o más pide la identidad verificada', async () => {
    env.unverified.add(MARTA);
    await expect(book(MARTA, { partySize: 7 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const small = await book(MARTA, { partySize: 6 });
    await expect(
      comida().reservations.update(MARTA, small.id, {
        date: TOMORROW,
        time: '21:00',
        partySize: 8,
        occasion: 'ninguna',
        notes: '',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    env.unverified.clear();
    await comida().reservations.cancel(MARTA, small.id);
    expect(await book(MARTA, { partySize: 7, time: '20:00' })).toMatchObject({ partySize: 7 });
  });

  test('si no vino no puede reseñar, y el local lo corrige durante un día (COM-06)', async () => {
    const table = await book(MARTA);
    const mark = (came: boolean) =>
      comida().reservations.setAttendance(table.restaurantId, table.id, came);
    // Antes de la hora no se sabe.
    await expect(mark(false)).rejects.toMatchObject({ code: 'CONFLICT' });
    later(36 * HOUR);
    const canReview = async () =>
      (await comida().reviews.list(table.restaurantId, MARTA)).canReview;
    expect(await canReview()).toBe(true);
    await mark(false);
    expect(await canReview()).toBe(false);
    expect((await comida().reservations.list(MARTA))[0]).toMatchObject({ noShow: true });
    await mark(true);
    expect(await canReview()).toBe(true);
    later(24 * HOUR);
    await expect(mark(false)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('repetir la misma reserva devuelve la que ya hay, sin ocupar otra mesa (AUD-107)', async () => {
    const first = await book(MARTA);
    const again = await book(MARTA);
    expect(again.id).toBe(first.id);
    expect(await comida().reservations.list(MARTA)).toHaveLength(1);
    // A la misma hora pero para otro grupo es otra reserva (AUD-109).
    const other = await book(MARTA, { partySize: 2 });
    expect(other.id).not.toBe(first.id);
    // Entre todas sus mesas a la vez no pasa de lo que cabe en una reserva: no llena el comedor.
    await expect(book(MARTA, { partySize: 12, time: '20:30' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('hoy solo se ofrecen las horas que quedan, hasta una hora antes de cerrar', async () => {
    const place = await restaurant('Can Segre');
    const today = await comida().reservations.availability(place.id, '2026-12-21', 2);
    expect(today.slots[0]).toEqual({ time: '13:30', free: true });
    expect(today.slots.at(-1)!.time).toBe('22:30');
    const tomorrow = await comida().reservations.availability(place.id, TOMORROW, 2);
    expect(tomorrow.slots[0]!.time).toBe('12:00');
    expect((await comida().reservations.availability(place.id, '2026-12-20', 2)).slots).toEqual([]);
    expect((await comida().reservations.availability(place.id, '2027-03-01', 2)).slots).toEqual([]);
  });

  test('en una hora llena se espera sitio; al quedar libre avisa y reservar saca de la lista', async () => {
    const full = await book(MARTA, { partySize: 12 });
    await book(LAIA, { partySize: 12, time: '20:00' });
    const wait = { restaurantId: full.restaurantId, date: TOMORROW, time: '20:30', partySize: 2 };
    // Con sitio no se espera: se reserva. Y una hora que no existe, tampoco.
    await expect(comida().waitlist.join(AINA, { ...wait, time: '18:30' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(comida().waitlist.join(AINA, { ...wait, time: '03:00' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const [entry] = await comida().waitlist.join(AINA, wait);
    expect(entry).toMatchObject({ restaurantName: 'Can Segre', time: '20:30', free: false });
    // Apuntarse otra vez a la misma hora no duplica la espera.
    expect(await comida().waitlist.join(AINA, { ...wait, partySize: 3 })).toHaveLength(1);
    // Nadie más ve ni borra la espera de Aina.
    expect(await comida().waitlist.list(MARTA)).toEqual([]);
    await expect(comida().waitlist.leave(MARTA, entry!.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await comida().waitlist.list(AINA)).toHaveLength(1);
    await comida().reservations.cancel(MARTA, full.id);
    expect((await comida().waitlist.list(AINA))[0]).toMatchObject({ free: true, partySize: 3 });
    // Con sitio, el centro avisa a quien esperaba; a nadie más.
    expect(await comida().center.notices!({ accountId: AINA, sessionId: 's' })).toMatchObject([
      { kind: 'comida.table', detail: `${TOMORROW}T20:30` },
    ]);
    expect(await comida().center.notices!({ accountId: MARTA, sessionId: 's' })).toEqual([]);
    await book(AINA, { partySize: 3, time: '20:30' });
    expect(await comida().waitlist.list(AINA)).toEqual([]);
  });

  test('la reserva queda confirmada con sus notas y ocupa plazas en las horas que se solapan', async () => {
    const mine = await book(MARTA, { partySize: 12 });
    expect(mine).toMatchObject({
      status: 'confirmada',
      restaurantName: 'Can Segre',
      date: TOMORROW,
      time: '21:00',
      occasion: 'cumpleanos',
      notes: 'Una persona celíaca',
    });
    await book(LAIA, { partySize: 12, time: '20:00' });
    // 24 plazas ocupadas entre las 20:00 y las 22:30: no cabe nadie más a las 20:30.
    await expect(book(LAIA, { partySize: 1, time: '20:30' })).rejects.toMatchObject({
      code: 'SLOT_FULL',
    });
    const slots = await comida().reservations.availability(mine.restaurantId, TOMORROW, 2);
    const free = (time: string) => slots.slots.find((slot) => slot.time === time)!.free;
    expect([free('18:30'), free('19:00'), free('20:30'), free('22:00'), free('22:30')]).toEqual([
      true,
      true,
      false,
      true,
      true,
    ]);
    expect(await comida().reservations.list(LAIA)).toHaveLength(1);
  });

  test('dos mesas que no coinciden no se suman entre sí (R3B-02)', async () => {
    // Una se va a las 21:30 y la otra llega a las 22:00: entre medias caben 12 de 24.
    await book(MARTA, { partySize: 12, time: '20:00' });
    const late = await book(LAIA, { partySize: 12, time: '22:00' });
    const { slots } = await comida().reservations.availability(late.restaurantId, TOMORROW, 12);
    expect(slots.find((slot) => slot.time === '21:00')).toMatchObject({ free: true });
    await book(AINA, { partySize: 12, time: '21:00' });
    const after = await comida().reservations.availability(late.restaurantId, TOMORROW, 1);
    expect(after.slots.find((slot) => slot.time === '21:00')).toMatchObject({ free: false });
  });

  test('las notas de una mesa se borran al mes, y las esperas al pasar su día (R3B-03)', async () => {
    const full = await book(MARTA, { partySize: 12 });
    await book(LAIA, { partySize: 12, time: '20:00' });
    await comida().waitlist.join(AINA, {
      restaurantId: full.restaurantId,
      date: TOMORROW,
      time: '20:30',
      partySize: 2,
    });
    const waits = async () =>
      (await env.client.query('select id from comida.waitlist')).rows.length;
    const notes = async () => (await comida().reservations.list(MARTA))[0]!.notes;
    later(24 * HOUR);
    await comida().purgeExpired();
    expect([await waits(), await notes()]).toEqual([1, 'Una persona celíaca']);
    later(30 * 24 * HOUR);
    await comida().purgeExpired();
    expect(await waits()).toBe(0);
    expect(await notes()).toBe('Una persona celíaca');
    later(24 * HOUR);
    await comida().purgeExpired();
    expect(await notes()).toBe('');
  });

  test('apuntarse a muchas horas a la vez no se salta el tope de esperas (R3B-09)', async () => {
    const { restaurantId } = await book(MARTA, { partySize: 12, time: '20:00' });
    await book(LAIA, { partySize: 12, time: '20:00' });
    await book(MARTA, { partySize: 12, time: '21:30', date: '2026-12-23' });
    await book(LAIA, { partySize: 12, time: '21:30', date: '2026-12-23' });
    const joins = await Promise.allSettled(
      [
        [TOMORROW, '19:00'],
        [TOMORROW, '19:30'],
        [TOMORROW, '20:00'],
        [TOMORROW, '20:30'],
        [TOMORROW, '21:00'],
        ['2026-12-23', '20:30'],
        ['2026-12-23', '21:00'],
        ['2026-12-23', '21:30'],
        ['2026-12-23', '22:00'],
        ['2026-12-23', '22:30'],
        ['2026-12-23', '20:30'],
        ['2026-12-23', '21:00'],
      ].map(([date, time]) =>
        comida().waitlist.join(AINA, { restaurantId, date: date!, time: time!, partySize: 2 }),
      ),
    );
    expect(await comida().waitlist.list(AINA)).toHaveLength(WAITLIST_MAX);
    expect(joins.some((join) => join.status === 'rejected')).toBe(true);
  });

  test('no se reserva fuera de horario, en el pasado ni donde no hay mesas', async () => {
    await expect(book(MARTA, { time: '23:00' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(book(MARTA, { date: '2026-12-21', time: '12:00' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await env.client.query("update comida.restaurants set seats = 0 where name = 'Can Segre'");
    expect((await restaurant('Can Segre')).reservable).toBe(false);
    await expect(book(MARTA)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('se cambia y se cancela mientras no haya pasado; después cuenta para reseñar', async () => {
    const mine = await book(MARTA);
    const moved = await comida().reservations.update(MARTA, mine.id, {
      date: TOMORROW,
      time: '21:30',
      partySize: 6,
      occasion: 'ninguna',
      notes: '',
    });
    expect(moved).toMatchObject({ time: '21:30', partySize: 6, notes: '' });
    await expect(comida().reservations.cancel(LAIA, mine.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const other = await book(MARTA, { time: '13:00' });
    expect((await comida().reservations.cancel(MARTA, other.id)).status).toBe('cancelada');
    expect((await comida().reviews.list(mine.restaurantId, MARTA)).canReview).toBe(false);
    // Las que están por venir van primero: una cancelada no las desplaza (AUD-60).
    expect((await comida().reservations.list(MARTA)).map((r) => r.status)).toEqual([
      'confirmada',
      'cancelada',
    ]);
    later(36 * HOUR);
    expect((await comida().reservations.list(MARTA)).map((r) => r.status)).toEqual([
      'cancelada',
      'pasada',
    ]);
    expect((await comida().reviews.list(mine.restaurantId, MARTA)).canReview).toBe(true);
    await expect(comida().reservations.cancel(MARTA, mine.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('hay un tope de reservas por venir, y la baja anula las pendientes y borra las notas', async () => {
    for (const day of [22, 23, 24, 25, 26]) await book(MARTA, { date: `2026-12-${day}` });
    await expect(book(MARTA, { time: '22:00' })).rejects.toMatchObject({
      code: 'RESERVATIONS_LIMIT',
    });
    expect((await comida().exportAccount(MARTA))?.reservations).toHaveLength(5);
    await comida().purgeAccount(MARTA);
    const after = await comida().reservations.list(MARTA);
    expect(after.every((r) => r.status === 'cancelada' && r.notes === '')).toBe(true);
  });
});

describe('Restaurantes con dueño (COM-28, EMP-03, EMP-05)', () => {
  const open = (change: Partial<OwnedRestaurantInput> = {}) =>
    comida().owners.create(LAIA, { ...LAIA_HOUSE, ...change });
  /** Marta pide fricandó para recoger en el restaurante de Laia. */
  const stews = (restaurantId: string, dishId: string, quantity: number): OrderCreate => ({
    restaurantId,
    mode: 'recoger',
    items: [{ dishId, quantity, note: 'Poco hecho' }],
    address: '',
    instructions: '',
    contactless: false,
    expectedTotalCents: quantity * STEW.priceCents,
    idempotencyKey: uuidv7(),
  });
  const orderStew = async (quantity: number) => {
    const house = await open();
    const stew = await comida().owners.addDish(LAIA, house.id, STEW);
    const order = await comida().orders.create(MARTA, stews(house.id, stew.id, quantity));
    return { house, stew, order };
  };

  test('quien lo da de alta lo gestiona, sale en el listado y nadie más ve su panel', async () => {
    const house = await open();
    const stew = await comida().owners.addDish(LAIA, house.id, STEW);
    expect(await comida().owners.list(LAIA)).toEqual([house]);
    expect(await comida().owners.list(MARTA)).toEqual([]);
    expect(await comida().owners.owns(LAIA, house.id)).toBe(true);
    expect(await comida().owners.owns(MARTA, house.id)).toBe(false);
    const seen = await comida().restaurants.get(house.id, MARTA);
    expect(dish(seen, 'Fricandó')).toMatchObject({ id: stew.id, allergens: ['gluten'] });
    for (const attempt of [
      comida().panel.of(MARTA, house.id),
      comida().owners.addDish(MARTA, house.id, STEW),
      comida().owners.setDishAvailable(MARTA, stew.id, false),
      comida().panel.of(LAIA, (await restaurant('Can Segre')).id),
    ]) {
      await expect(attempt).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });

  test('hay un máximo de restaurantes por cuenta', async () => {
    for (let n = 0; n < 3; n += 1) await open({ name: `Local ${n}` });
    await expect(open()).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('el panel enseña pedidos y reservas sin decir de quién son, y un plato retirado no se vende', async () => {
    const { house, stew, order } = await orderStew(2);
    await comida().reservations.create(MARTA, {
      restaurantId: house.id,
      date: '2026-12-22',
      time: '21:00',
      partySize: 4,
      occasion: 'cumpleanos',
      notes: 'Una persona celíaca',
    });
    const panel = await comida().panel.of(LAIA, house.id);
    expect(panel.pastTables).toBeUndefined();
    expect(panel).toMatchObject({
      missing: expect.not.arrayContaining(['carta']),
      ordersToday: 1,
      salesTodayCents: 2400,
      orders: [{ id: order.id, mode: 'recoger', items: [{ name: 'Fricandó', quantity: 2 }] }],
      reservations: [{ date: '2026-12-22', time: '21:00', partySize: 4 }],
      dishes: [{ name: 'Fricandó', available: true, section: 'Platos' }],
    });
    expect(JSON.stringify(panel)).not.toContain(MARTA);

    await comida().owners.setDishAvailable(LAIA, stew.id, false);
    expect((await comida().panel.of(LAIA, house.id)).dishes[0]!.available).toBe(false);
    expect((await comida().restaurants.get(house.id, MARTA)).sections).toEqual([]);
  });

  test('las mesas que ya han empezado siguen un día en el panel, para decir quién no vino', async () => {
    const house = await open();
    const { id } = await comida().reservations.create(MARTA, {
      restaurantId: house.id,
      date: '2026-12-22',
      time: '21:00',
      partySize: 2,
      occasion: 'ninguna',
      notes: '',
    });
    later(36 * HOUR);
    const past = async () => (await comida().panel.of(LAIA, house.id)).pastTables;
    expect(await past()).toMatchObject([{ id }]);
    await expect(comida().owners.setAttendance(MARTA, id, false)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.setAttendance(LAIA, id, false);
    expect(await past()).toMatchObject([{ id, noShow: true }]);
    later(24 * HOUR);
    expect(await past()).toBeUndefined();
  });

  test('solo el dueño responde a una reseña; la respuesta la ve todo el mundo y se puede quitar', async () => {
    const { house } = await orderStew(1);
    later(2 * HOUR);
    const { reviews } = await comida().reviews.save(MARTA, house.id, { stars: 4, text: 'Bien.' });
    const review = reviews[0]!;
    expect(review.reply).toBeNull();
    await expect(comida().owners.reply(MARTA, review.id, 'Gracias')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.reply(LAIA, review.id, 'Gracias por venir');
    expect((await comida().reviews.list(house.id, MARTA)).reviews[0]!.reply).toBe(
      'Gracias por venir',
    );
    await comida().owners.reply(LAIA, review.id, '');
    expect((await comida().reviews.list(house.id, MARTA)).reviews[0]!.reply).toBeNull();
  });

  test('al darse de baja, sus restaurantes dejan de salir', async () => {
    const house = await open();
    await comida().purgeAccount(LAIA);
    await expect(comida().restaurants.get(house.id, MARTA)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('si su dueño tiene una medida, deja de atender; lo ya reservado se sigue viendo (MED-01)', async () => {
    const { house, stew } = await orderStew(1);
    const when = { date: '2026-12-22', time: '21:00', partySize: 2 };
    const booking = { restaurantId: house.id, ...when, occasion: 'ninguna' as const, notes: '' };
    const booked = await comida().reservations.create(MARTA, booking);
    const spent = env.wallet.balance(MARTA);
    env.inactive.add(LAIA);
    for (const attempt of [
      () => comida().restaurants.get(house.id, MARTA),
      () => comida().orders.create(MARTA, stews(house.id, stew.id, 1)),
      () => comida().reservations.create(MARTA, { ...booking, time: '20:00' }),
      () => comida().reservations.update(MARTA, booked.id, booking),
      () => comida().groups.create(MARTA, { restaurantId: house.id, mode: 'recoger', address: '' }),
    ])
      await expect(attempt()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(env.wallet.balance(MARTA)).toBe(spent);
    const shown = async () => (await comida().restaurants.list({}, MARTA)).map((card) => card.id);
    expect(await shown()).not.toContain(house.id);
    expect(await comida().restaurants.productsOf(house.id)).toEqual([]);
    // Quien lo gestiona lo ve, y quien había reservado puede anular.
    expect((await comida().restaurants.get(house.id, LAIA)).id).toBe(house.id);
    expect(await comida().reservations.list(MARTA)).toHaveLength(1);
    env.inactive.delete(LAIA);
    expect(await shown()).toContain(house.id);
  });

  test('el dueño cobra lo vendido sin la comisión, una vez, cuando ya no se puede reclamar (COM-29)', async () => {
    const DAY = 24 * HOUR;
    const { house } = await orderStew(2);
    const due = async () => (await comida().settlements.list(LAIA, house.id)).pending;
    // Recién entregado aún se puede reclamar: no hay nada que cobrar.
    later(2 * HOUR);
    expect(await due()).toEqual({ orders: 0, netCents: 0 });
    await expect(comida().settlements.settle(LAIA, house.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    later(DAY);
    expect(await due()).toEqual({ orders: 1, netCents: 2160 });
    await expect(comida().settlements.list(MARTA, house.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(comida().settlements.settle(MARTA, house.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // Sin cuenta de Banco la liquidación queda escrita y se ingresa al reintentar, una sola vez.
    await expect(comida().settlements.settle(LAIA, house.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await comida().settlements.list(LAIA, house.id)).settlements).toMatchObject([
      { paid: false, netCents: 2160 },
    ]);
    // El repaso de cada hora lo intenta sin darlo por avería: aún no hay cuenta (R10A-06).
    await comida().settlePayouts();
    env.wallet.balances.set(LAIA, 0);
    await comida().settlePayouts();
    await comida().settlePayouts();
    expect(env.wallet.balance(LAIA)).toBe(2160);
    const [paid] = (await comida().settlements.list(LAIA, house.id)).settlements;
    expect(paid).toMatchObject({
      orders: 1,
      grossCents: 2400,
      commissionCents: 240,
      netCents: 2160,
      paid: true,
    });
    expect(env.wallet.balance(LAIA)).toBe(2160);
    expect(await due()).toEqual({ orders: 0, netCents: 0 });
    await expect(comida().settlements.settle(LAIA, house.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(env.wallet.balance(LAIA)).toBe(2160);
  });

  test('un pedido con un «no llegó» abierto no se liquida hasta que se decide (R4A-01)', async () => {
    const { house, order } = await orderStew(2);
    env.wallet.balances.set(LAIA, 0);
    const claim: OrderIssueInput = { reason: 'no-llego', items: [], text: '' };
    later(2 * HOUR);
    await comida().claims.report(MARTA, order.id, claim);
    expect(await comida().settlements.heldCents()).toBe(2400);
    later(26 * HOUR);
    const settle = () => comida().settlements.settle(LAIA, house.id);
    await expect(settle()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await comida().settlements.list(LAIA, house.id)).pending.orders).toBe(0);
    // Quien vende tampoco se da de baja con eso sin decidir.
    await expect(comida().assertSettled(LAIA)).rejects.toMatchObject({ code: 'ORDERS_OPEN' });
    await comida().claims.answer('revision', order.id, false, { restaurantId: house.id });
    await expect(settle()).rejects.toMatchObject({ code: 'CONFLICT' });
    await comida().claims.answer('soporte', order.id, false, { answer: 'Consta la entrega.' });
    expect(await settle()).toMatchObject({ orders: 1, netCents: 2160, paid: true });
    expect(await comida().settlements.heldCents()).toBe(0);
  });

  test('el envío no se queda sin dueño: va con la comisión de LUMEN (R4A-06)', async () => {
    const house = await open({ deliveryFeeCents: 250 });
    const stew = await comida().owners.addDish(LAIA, house.id, STEW);
    env.wallet.balances.set(LAIA, 0);
    await comida().orders.create(MARTA, {
      ...stews(house.id, stew.id, 1),
      mode: 'domicilio',
      address: 'Carrer Major 14',
      expectedTotalCents: STEW.priceCents + 250,
    });
    later(48 * HOUR);
    const payout = jest.spyOn(env.wallet, 'payout');
    const paid = await comida().settlements.settle(LAIA, house.id);
    expect(paid).toMatchObject({ grossCents: 1200, commissionCents: 120, netCents: 1080 });
    expect(payout).toHaveBeenCalledWith(
      LAIA,
      expect.objectContaining({ amountCents: 1080, feeCents: 370 }),
    );
  });

  test('si se devuelven todos los platos, el envío que queda va en la siguiente liquidación (R3B-05)', async () => {
    const house = await open({ deliveryFeeCents: 250 });
    const stew = await comida().owners.addDish(LAIA, house.id, STEW);
    env.wallet.balances.set(LAIA, 0);
    const order = await comida().orders.create(MARTA, {
      ...stews(house.id, stew.id, 1),
      mode: 'domicilio',
      address: 'Carrer Major 14',
      expectedTotalCents: STEW.priceCents + 250,
    });
    later(2 * HOUR);
    await comida().claims.report(MARTA, order.id, { reason: 'llego-mal', items: [0], text: '' });
    await comida().claims.answer('revision', order.id, true, { restaurantId: house.id });
    await comida().orders.create(MARTA, stews(house.id, stew.id, 1));
    later(48 * HOUR);
    const payout = jest.spyOn(env.wallet, 'payout');
    await comida().settlements.settle(LAIA, house.id);
    expect(payout).toHaveBeenCalledWith(
      LAIA,
      expect.objectContaining({ amountCents: 1080, feeCents: 120 + 250 }),
    );
  });

  test('quien lleva el restaurante ve lo que espera; quien pide, lo que le han cancelado (TRV-04)', async () => {
    const notices = async (accountId: string) =>
      (await comida().center.notices!({ accountId, sessionId: 's' })).map(
        ({ kind, ref, others }) => ({ kind, ref, others }),
      );
    const { house, stew, order } = await orderStew(1);
    const second = await comida().orders.create(MARTA, stews(house.id, stew.id, 1));
    const { id: tableId } = await comida().reservations.create(MARTA, {
      restaurantId: house.id,
      date: '2026-12-23',
      time: '20:00',
      partySize: 2,
      occasion: 'ninguna',
      notes: '',
    });
    expect(await notices(LAIA)).toEqual([
      { kind: 'comida.order', ref: house.id, others: 1 },
      { kind: 'comida.booking', ref: house.id, others: 0 },
    ]);
    expect(await notices(MARTA)).toEqual([]);
    await comida().owners.rejectOrder(LAIA, second.id);
    expect(await notices(MARTA)).toEqual([{ kind: 'comida.rejected', ref: second.id, others: 0 }]);
    later(2 * HOUR);
    await comida().claims.report(MARTA, order.id, { reason: 'no-llego', items: [], text: '' });
    // Lo que ya salió de la cocina deja de avisar; el «no llegó», hasta que se conteste.
    expect(await notices(LAIA)).toEqual([
      { kind: 'comida.booking', ref: house.id, others: 0 },
      { kind: 'comida.claim', ref: house.id, others: 0 },
    ]);
    // Al cerrar el restaurante, la mesa se cancela y se le dice a quien la tenía.
    await comida().purgeAccount(LAIA);
    expect(await notices(MARTA)).toContainEqual({
      kind: 'comida.tableCancelled',
      ref: tableId,
      others: 0,
    });
    expect(await comida().reservations.list(MARTA)).toMatchObject([{ id: tableId }]);
  });

  test('lo que cancela quien pide, lo que ya pasó y lo contestado no avisan a nadie (TRV-04)', async () => {
    const kinds = async (accountId: string) =>
      (await comida().center.notices!({ accountId, sessionId: 's' })).map(({ kind }) => kind);
    const { house, stew, order } = await orderStew(1);
    const book = (time: string) =>
      comida().reservations.create(MARTA, {
        restaurantId: house.id,
        date: '2026-12-23',
        time,
        partySize: 2,
        occasion: 'ninguna',
        notes: '',
      });
    // Lo cancela quien lo pidió: ni el restaurante lo espera ni a quien pide se le dice nada.
    const regretted = await comida().orders.create(MARTA, stews(house.id, stew.id, 1));
    await comida().orders.cancel(MARTA, regretted.id);
    await comida().reservations.cancel(MARTA, (await book('20:00')).id);
    expect(await kinds(LAIA)).toEqual(['comida.order']);
    expect(await kinds(MARTA)).toEqual([]);
    await book('21:00');
    expect(await kinds(LAIA)).toEqual(['comida.order', 'comida.booking']);
    later(2 * HOUR);
    await comida().claims.report(MARTA, order.id, { reason: 'no-llego', items: [], text: '' });
    expect(await kinds(LAIA)).toEqual(['comida.booking', 'comida.claim']);
    await comida().owners.answerClaim(LAIA, order.id, { refund: true });
    later(3 * 24 * HOUR);
    expect(await kinds(LAIA)).toEqual([]);
  });

  test('lo que entra mientras se da de baja quien vende se cancela y se devuelve (R4A-04)', async () => {
    const { order } = await orderStew(2);
    env.wallet.failNextRefund = true;
    await comida().purgeAccount(LAIA);
    expect(await comida().orders.get(MARTA, order.id)).toMatchObject({
      status: 'cancelado',
      rejected: true,
    });
    await expectRefundRetried();
  });

  test('una baja ingresa antes lo vendido, y espera si el dinero aún puede moverse', async () => {
    const { house, order } = await orderStew(1);
    const refused = { code: 'ORDERS_OPEN' };
    // Quien compra: el restaurante todavía puede rechazar el pedido y devolvérselo.
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject(refused);
    later(2 * HOUR);
    await comida().assertSettled(MARTA);
    // Quien vende: aún se lo pueden reclamar.
    env.wallet.balances.set(LAIA, 0);
    await expect(comida().assertSettled(LAIA)).rejects.toMatchObject(refused);
    later(24 * HOUR);
    await comida().assertSettled(LAIA);
    expect(env.wallet.balance(LAIA)).toBe(1080);
    expect((await comida().settlements.list(LAIA, house.id)).pending.orders).toBe(0);
    expect(order.totalCents).toBe(1200);
  });

  test('lo devuelto al cliente no se liquida, y lo cancelado en cocina sí se paga', () => {
    const order = { subtotalCents: 2000, deliveryFeeCents: 150, totalCents: 2150 };
    const earned = (change: object) => earnedCents({ ...order, ...change } as never);
    expect(earned({ cancelledAt: null, refundCents: 0 })).toBe(2000);
    expect(earned({ cancelledAt: null, refundCents: 800 })).toBe(1200);
    expect(earned({ cancelledAt: null, refundCents: 2150 })).toBe(0);
    expect(earned({ cancelledAt: new Date(), refundCents: 150 })).toBe(2000);
    // El envío que se queda pagado para el grupo es de LUMEN, no del restaurante.
    const feeKept = { cancelledAt: new Date(), feeKept: true };
    expect(earned({ ...feeKept, refundCents: 2000 })).toBe(0);
    expect(earned({ ...feeKept, refundCents: 0 })).toBe(2000);
    expect(earned({ cancelledAt: new Date(), refundCents: 2150 })).toBe(0);
  });

  test('el dueño rechaza un pedido que no ha salido: el cliente recupera todo y no se liquida', async () => {
    const { house, order } = await orderStew(2);
    expect((await comida().panel.of(LAIA, house.id)).orders[0]!.canReject).toBe(true);
    await expect(comida().owners.rejectOrder(MARTA, order.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.rejectOrder(LAIA, order.id);
    await comida().owners.rejectOrder(LAIA, order.id);
    expect(env.wallet.balance(MARTA)).toBe(10_000);
    expect(await comida().orders.get(MARTA, order.id)).toMatchObject({
      status: 'cancelado',
      rejected: true,
      refundedCents: 2400,
    });
    expect((await comida().panel.of(LAIA, house.id)).orders).toEqual([]);
    later(48 * HOUR);
    expect((await comida().settlements.list(LAIA, house.id)).pending.orders).toBe(0);
  });

  test('un pedido que ya ha salido no se puede rechazar', async () => {
    const { order } = await orderStew(1);
    later(2 * HOUR);
    await expect(comida().owners.rejectOrder(LAIA, order.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});

describe('Portada personal, recomendaciones y descuentos por reservar (COM-01, COM-08, COM-19)', () => {
  const NURIA = '01900000-0000-7000-8000-000000000003';
  const names = (cards: { name: string }[]) => cards.map((card) => card.name);

  test('sin historial salen los destacados y los descuentos; al pedir aparecen «otra vez» y «para ti»', async () => {
    const empty = await comida().home.modules(MARTA);
    expect(empty.again).toEqual([]);
    expect(empty.forYou.length).toBeGreaterThan(0);
    expect(empty.deals).toMatchObject([{ name: 'Can Segre', bookingDiscountPercent: 15 }]);

    const cancelled = await comida().orders.create(MARTA, await twoRices());
    await comida().orders.cancel(MARTA, cancelled.id);
    expect((await comida().home.modules(MARTA)).again).toEqual([]);

    await comida().orders.create(MARTA, await twoRices());
    const home = await comida().home.modules(MARTA);
    expect(names(home.again)).toEqual(['Can Segre']);
    // «Para ti» propone la misma cocina en sitios donde aún no ha pedido, nunca el mismo sitio.
    expect(names(home.forYou)).not.toContain('Can Segre');
    for (const card of home.forYou) expect(card.cuisine).toBe('catalana');
    // Sin su permiso, los pedidos no eligen lo que se le propone; repetir es su propio historial.
    env.discreet.add(MARTA);
    const discreet = await comida().home.modules(MARTA);
    expect(names(discreet.again)).toEqual(['Can Segre']);
    expect(names(discreet.forYou)).toEqual(names(empty.forYou));
    // Los hábitos son de cada persona.
    expect((await comida().home.modules(LAIA)).again).toEqual([]);
  });

  test('la recomendación más reciente sale aunque otros locales tengan más votos (AUD-52)', async () => {
    const cards = await comida().restaurants.list({}, MARTA);
    const [fresh, ...popular] = cards;
    for (const place of popular.slice(0, 3)) {
      await comida().restaurants.setRecommended(LAIA, place.id, true);
      await comida().restaurants.setRecommended(NURIA, place.id, true);
    }
    later(60_000);
    await comida().restaurants.setRecommended(LAIA, fresh!.id, true);
    const picks = await comida().home.recommendedBy(MARTA, [LAIA, NURIA], 3);
    expect(picks).toHaveLength(3);
    expect(picks.map((pick) => pick.restaurant.id)).toContain(fresh!.id);
    expect(picks[0]!.by).toHaveLength(2);
  });

  test('una recomendación se ve solo entre las cuentas por las que se pregunta y se puede quitar', async () => {
    const place = await restaurant('Can Segre');
    await comida().restaurants.setRecommended(LAIA, place.id, true);
    await comida().restaurants.setRecommended(LAIA, place.id, true);
    await comida().restaurants.setRecommended(NURIA, place.id, true);
    expect(await comida().home.recommendedBy(MARTA, [])).toEqual([]);
    const picks = await comida().home.recommendedBy(MARTA, [LAIA, NURIA, MARTA]);
    expect(picks).toHaveLength(1);
    expect(picks[0]!.restaurant).toMatchObject({ name: 'Can Segre', recommended: false });
    expect([...picks[0]!.by].sort()).toEqual([LAIA, NURIA].sort());
    expect((await comida().restaurants.get(place.id, LAIA)).recommended).toBe(true);
    // Volver a recomendar lo pone al día: quien lo acaba de recomendar sale primero (AUD-11).
    later(60_000);
    await comida().restaurants.setRecommended(LAIA, place.id, true);
    expect((await comida().home.recommendedBy(MARTA, [LAIA, NURIA]))[0]!.by).toEqual([LAIA, NURIA]);

    await comida().restaurants.setRecommended(LAIA, place.id, false);
    await comida().purgeAccount(NURIA);
    expect(await comida().home.recommendedBy(MARTA, [LAIA, NURIA])).toEqual([]);
    await expect(comida().restaurants.setRecommended(MARTA, uuidv7(), true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('la reserva guarda el descuento del día en que se hizo, y solo el dueño lo cambia', async () => {
    const house = await comida().owners.create(LAIA, {
      name: 'Casa Laia',
      cuisine: 'catalana',
      priceLevel: 2,
      description: 'Cocina de mercado',
      address: 'Carrer de Baix 3',
      prepMinutes: 20,
      delivery: true,
      pickup: true,
      deliveryFeeCents: 150,
      opensAt: '00:00',
      closesAt: '00:00',
      seats: 20,
    });
    const book = (time: string) =>
      comida().reservations.create(MARTA, {
        restaurantId: house.id,
        date: '2026-12-22',
        time,
        partySize: 2,
        occasion: 'ninguna',
        notes: '',
      });
    expect((await book('20:00')).discountPercent).toBe(0);
    await expect(comida().owners.setBookingDiscount(MARTA, house.id, 20)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.setBookingDiscount(LAIA, house.id, 20);
    expect((await comida().restaurants.get(house.id, MARTA)).bookingDiscountPercent).toBe(20);
    const discounted = await book('21:00');
    expect(discounted.discountPercent).toBe(20);
    // Los datos del local también son cosa del dueño y valen desde ya (COM-28, AUD-05).
    const venue = await comida().owners.venue(LAIA, house.id);
    const hours = { opensAt: '20:00', closesAt: '23:00', seats: 12, prepMinutes: 35 };
    const next = { ...venue, ...hours, business: FOOD_BUSINESS };
    for (const attempt of [
      comida().owners.venue(MARTA, house.id),
      comida().owners.setVenue(MARTA, house.id, next),
    ]) {
      await expect(attempt).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    await comida().owners.setVenue(LAIA, house.id, next);
    expect(await comida().owners.venue(LAIA, house.id)).toEqual(next);
    // Quién vende lo lee cualquiera antes de pagar (NUC-06).
    expect(await comida().restaurants.seller(house.id, MARTA)).toEqual({
      business: FOOD_BUSINESS,
    });
    expect(await comida().restaurants.get(house.id, MARTA)).toMatchObject({
      open: false,
      closesAt: '23:00',
    });
    expect((await comida().owners.list(LAIA))[0]).toMatchObject({ opensAt: '20:00' });
    // Quitar el descuento no cambia las reservas ya hechas.
    await comida().owners.setBookingDiscount(LAIA, house.id, 0);
    const mine = await comida().reservations.list(MARTA);
    expect(mine.map((r) => r.discountPercent).sort()).toEqual([0, 20]);
    // Quien lleva el local no lo reseña aunque tenga una reserva pasada; su clienta sí (SEG-27).
    await comida().reservations.create(LAIA, {
      restaurantId: house.id,
      date: '2026-12-22',
      time: '22:00',
      partySize: 2,
      occasion: 'ninguna',
      notes: '',
    });
    later(3 * 24 * HOUR);
    expect((await comida().reviews.list(house.id, LAIA)).canReview).toBe(false);
    expect((await comida().reviews.list(house.id, MARTA)).canReview).toBe(true);
    await expect(
      comida().reviews.save(LAIA, house.id, { stars: 5, text: 'El mejor.' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('Pedido de grupo (COM-14)', () => {
  const HOME = 'Carrer Major 14, 2n 1a';
  const open = async () => {
    const place = await restaurant('Can Segre');
    return comida().groups.create(MARTA, {
      restaurantId: place.id,
      mode: 'domicilio',
      address: HOME,
    });
  };
  /** Dos arroces dentro del grupo: 29,00 €, más 1,90 € de envío solo para la primera parte. */
  const part = async (groupId: string, expectedTotalCents: number) =>
    twoRices({ groupId, expectedTotalCents, address: 'Otra calle 1', mode: 'recoger' });

  beforeEach(() => {
    env.wallet.balances.set(LAIA, 10_000);
  });

  test('cada persona paga lo suyo, el envío se paga una vez y todo va a la dirección del grupo', async () => {
    const group = await open();
    expect(group).toMatchObject({ open: true, hostId: MARTA, feePending: true, parts: [] });
    const first = await comida().orders.create(LAIA, await part(group.id, 3090));
    // La parte no elige entrega: manda la del grupo.
    expect(first).toMatchObject({ mode: 'domicilio', address: HOME, groupId: group.id });
    // Quien llega después con el total viejo (con envío) no paga: tiene que ver el nuevo.
    await expect(comida().orders.create(MARTA, await part(group.id, 3090))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await comida().orders.create(MARTA, await part(group.id, 2900));
    expect(env.wallet.balance(LAIA)).toBe(10_000 - 3090);
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 2900);
    const seen = await comida().groups.get(MARTA, group.id);
    expect(seen.feePending).toBe(false);
    // Dos partes del mismo milisegundo no tienen un orden fijo: se comparan sin él.
    expect(seen.parts).toHaveLength(2);
    expect(seen.parts).toEqual(
      expect.arrayContaining([
        { ownerId: LAIA, itemCount: 2, totalCents: 3090 },
        { ownerId: MARTA, itemCount: 2, totalCents: 2900 },
      ]),
    );
  });

  test('solo quien lo abrió lo cierra; cerrado, caducado o de otro restaurante no admite partes', async () => {
    const group = await open();
    await expect(comida().groups.close(LAIA, group.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const other = await restaurant('Forno Ponent');
    await expect(
      comida().orders.create(LAIA, {
        ...(await part(group.id, 3090)),
        restaurantId: other.id,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await comida().groups.close(MARTA, group.id);
    expect((await comida().groups.get(MARTA, group.id)).open).toBe(false);
    await expect(comida().orders.create(LAIA, await part(group.id, 3090))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const second = await open();
    later(2 * HOUR + MINUTE);
    expect((await comida().groups.get(MARTA, second.id)).open).toBe(false);
    expect(env.wallet.balance(LAIA)).toBe(10_000);
    await expect(comida().groups.get(MARTA, uuidv7())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('quien pagó el envío no se lo lleva si queda alguien más; si lo rechazan, lo paga otra parte', async () => {
    const group = await open();
    const payer = await comida().orders.create(LAIA, await part(group.id, 3090));
    await comida().orders.create(MARTA, await part(group.id, 2900));
    // Antes de confirmar ya dice que solo vuelven los platos.
    const seen = await comida().orders.get(LAIA, payer.id);
    expect(seen.cancellation).toEqual({ allowed: true, refundCents: 2900 });
    const cancelled = await comida().orders.cancel(LAIA, payer.id);
    expect(cancelled.refundedCents).toBe(2900);
    expect(env.wallet.balance(LAIA)).toBe(10_000 - 190);
    expect((await comida().groups.get(LAIA, group.id)).feePending).toBe(false);

    const other = await open();
    const first = await comida().orders.create(LAIA, await part(other.id, 3090));
    await comida().orders.create(MARTA, await part(other.id, 2900));
    await comida().orders.reject(first.restaurantId, first.id);
    expect((await comida().orders.get(LAIA, first.id)).refundedCents).toBe(3090);
    expect((await comida().groups.get(LAIA, other.id)).feePending).toBe(true);
    await expect(comida().orders.create(LAIA, await part(other.id, 2900))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await comida().orders.create(LAIA, await part(other.id, 3090));
  });

  test.each([
    ['cancela', (id: string) => comida().orders.cancel(MARTA, id)],
    [
      'es rechazado',
      async (id: string) => {
        const { restaurantId } = await comida().orders.get(MARTA, id);
        await comida().orders.reject(restaurantId, id);
      },
    ],
  ])(
    'si el último del grupo %s no hay reparto: el envío también vuelve (R9A-01)',
    async (_, go) => {
      const group = await open();
      const payer = await comida().orders.create(LAIA, await part(group.id, 3090));
      const last = await comida().orders.create(MARTA, await part(group.id, 2900));
      await comida().orders.cancel(LAIA, payer.id);
      expect(env.wallet.balance(LAIA)).toBe(10_000 - 190);
      expect(await comida().settlements.heldCents()).toBe(2900 + 190);
      await go(last.id);
      expect(env.wallet.balance(LAIA)).toBe(10_000);
      expect((await comida().orders.get(LAIA, payer.id)).refundedCents).toBe(3090);
      expect(await comida().settlements.heldCents()).toBe(0);
      expect(await comida().settleRefunds()).toBe(0);
      // Quien se sume ahora paga su envío.
      expect((await comida().groups.get(LAIA, group.id)).feePending).toBe(true);
    },
  );

  test('una parte cancelada deja de contar, y la baja de quien lo abrió borra la dirección', async () => {
    const group = await open();
    const mine = await comida().orders.create(LAIA, await part(group.id, 3090));
    await comida().orders.cancel(LAIA, mine.id);
    expect(await comida().groups.get(MARTA, group.id)).toMatchObject({
      parts: [],
      feePending: true,
    });
    await comida().purgeAccount(MARTA);
    expect(await comida().groups.get(MARTA, group.id)).toMatchObject({ address: '', open: false });
  });
});
