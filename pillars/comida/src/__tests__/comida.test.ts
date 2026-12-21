import { ALLERGENS, type OrderCreate, type Restaurant } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { setupComida } from '../testing';
import { isOpen } from '../restaurants';

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let env: Awaited<ReturnType<typeof setupComida>>;
const comida = () => env.comida;
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};
const restaurant = async (name: string): Promise<Restaurant> => {
  const cards = await comida().restaurants.list({});
  return comida().restaurants.get(cards.find((card) => card.name === name)!.id);
};
const dish = (place: Restaurant, name: string) =>
  place.sections.flatMap((section) => section.dishes).find((d) => d.name === name)!;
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

beforeEach(async () => {
  env = await setupComida();
  env.wallet.balances.set(MARTA, 10_000);
});
afterEach(() => env.close());

describe('Restaurantes y carta (COM-02, COM-04, COM-23)', () => {
  test('la lista filtra por cocina, dieta, modo y texto, con los abiertos primero', async () => {
    const all = await comida().restaurants.list({});
    expect(all).toHaveLength(6);
    expect(all.every((card) => card.open)).toBe(true);
    const names = async (query: Parameters<ReturnType<typeof comida>['restaurants']['list']>[0]) =>
      (await comida().restaurants.list(query)).map((card) => card.name);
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
    expect(await names({ q: 'pizza' })).toEqual(['Forno Ponent']);
    expect(await names({ q: '100%' })).toEqual([]);
    // De madrugada solo quedan los que no cierran, y los cerrados van al final.
    later(15 * HOUR);
    const night = await comida().restaurants.list({});
    expect(night.filter((card) => card.open).map((card) => card.name)).toEqual([
      'Verd Viu',
      'Forno Ponent',
    ]);
    expect(night.at(-1)!.open).toBe(false);
  });

  test('el horario entiende los cierres pasada la medianoche', () => {
    const at = (time: string) => new Date(`2026-12-21T${time}:00+01:00`);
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
    for (const card of await comida().restaurants.list({})) {
      const { sections } = await comida().restaurants.get(card.id);
      for (const item of sections.flatMap((section) => section.dishes)) {
        expect(Array.isArray(item.allergens)).toBe(true);
        expect(item.allergens.every((a) => ALLERGENS.includes(a))).toBe(true);
      }
    }
    await expect(comida().restaurants.get(MARTA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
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
    await expect(comida().orders.cancel(MARTA, order.id)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(env.wallet.balance(MARTA)).toBe(10_000 - 3090);
    expect((await comida().orders.get(MARTA, order.id)).status).toBe('cancelado');
    expect(await comida().settleRefunds()).toBe(1);
    expect(await comida().settleRefunds()).toBe(0);
    expect(env.wallet.balance(MARTA)).toBe(10_000);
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
    await comida().addresses.remove(MARTA, saved.id);
    for (let i = 0; i < 10; i++) await comida().addresses.add(MARTA, home);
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

  test('un plato retirado de la carta no se puede repetir', async () => {
    const order = await comida().orders.create(MARTA, await twoRices());
    await env.client.query(
      "update comida.dishes set available = false where name like 'Arroz de m%'",
    );
    expect((await comida().orders.get(MARTA, order.id)).items[0]!.dishId).toBeNull();
  });
});
