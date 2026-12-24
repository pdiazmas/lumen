import type { DishInput, OrderCreate, OwnedRestaurantInput } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { setupComida } from '../testing';

/** Lo que no puede pasar con el dinero de Comida: pagar dos veces, devolver dos veces o perderlo. */

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const POL = '01900000-0000-7000-8000-000000000003';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const HOME = 'Carrer Major 14, 2n 1a';

const HOUSE: OwnedRestaurantInput = {
  name: 'Casa Laia',
  cuisine: 'catalana',
  priceLevel: 2,
  description: 'Cocina de mercado',
  address: 'Carrer de Baix 3',
  prepMinutes: 20,
  delivery: true,
  pickup: true,
  deliveryFeeCents: 200,
  opensAt: '00:00',
  closesAt: '00:00',
  seats: 20,
};
const STEW: DishInput = {
  section: 'Platos',
  name: 'Fricandó',
  description: 'Con setas',
  priceCents: 1200,
  allergens: ['gluten'],
  traces: ['apio'],
  diets: [],
};
const FLAN: DishInput = { ...STEW, name: 'Flan', priceCents: 400, allergens: ['huevos'] };

let env: Awaited<ReturnType<typeof setupComida>>;
let venueId: string;
let stewId: string;
let flanId: string;
const comida = () => env.comida;
const balance = (id: string) => env.wallet.balance(id);
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};

beforeEach(async () => {
  env = await setupComida();
  for (const id of [MARTA, POL]) env.wallet.balances.set(id, 10_000);
  venueId = (await comida().owners.create(LAIA, HOUSE)).id;
  stewId = (await comida().owners.addDish(LAIA, venueId, STEW)).id;
  flanId = (await comida().owners.addDish(LAIA, venueId, FLAN)).id;
});
afterEach(() => env.close());

/** Un fricandó y un flan a domicilio: 16,00 € más 2,00 € de envío. */
const meal = (change: Partial<OrderCreate> = {}): OrderCreate => ({
  restaurantId: venueId,
  mode: 'domicilio',
  items: [stewId, flanId].map((dishId) => ({ dishId, quantity: 1, note: '' })),
  address: HOME,
  instructions: '',
  contactless: false,
  expectedTotalCents: 1800,
  idempotencyKey: uuidv7(),
  ...change,
});
const order = (who = MARTA, change: Partial<OrderCreate> = {}) =>
  comida().orders.create(who, meal(change));
const pending = async () => (await comida().settlements.list(LAIA, venueId)).pending;

describe('Cobros que no acaban en pedido (SEG-01)', () => {
  /** El grupo se cierra justo mientras se cobra: el cobro sale y el pedido no se guarda. */
  const failedOrder = async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'domicilio',
      address: HOME,
    });
    const charge = env.wallet.charge.bind(env.wallet);
    env.wallet.charge = async (...args) => {
      await comida().groups.close(MARTA, group.id);
      return charge(...args);
    };
    const input = meal({ groupId: group.id });
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'CONFLICT' });
    env.wallet.charge = charge;
    return input;
  };

  test('la clave de un pedido fallido y devuelto no sirve para pedir gratis', async () => {
    const { groupId: _group, ...input } = await failedOrder();
    expect(balance(MARTA)).toBe(10_000);
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'CONFLICT' });
    later(31 * 24 * HOUR);
    expect(await comida().settleIntents()).toBe(0);
    expect(balance(MARTA)).toBe(10_000);
    expect(await comida().orders.list(MARTA)).toEqual([]);
  });

  test('si la devolución también falla, se repite más tarde y la clave sigue anulada', async () => {
    env.wallet.failNextRefund = true;
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'recoger',
      address: '',
    });
    const charge = env.wallet.charge.bind(env.wallet);
    env.wallet.charge = async (...args) => {
      await comida().groups.close(MARTA, group.id);
      return charge(...args);
    };
    const input = meal({ groupId: group.id, expectedTotalCents: 1600 });
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(balance(MARTA)).toBe(8400);
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject({ code: 'ORDERS_OPEN' });
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code: 'CONFLICT' });
    later(11 * MINUTE);
    expect(await comida().settleIntents()).toBe(1);
    expect(balance(MARTA)).toBe(10_000);
    await comida().assertSettled(MARTA);
  });

  test('la misma petición repetida a la vez es un solo pedido y un solo cobro', async () => {
    const input = meal();
    const made = await Promise.all(
      Array.from({ length: 5 }, () => comida().orders.create(MARTA, input)),
    );
    expect(new Set(made.map((one) => one.id)).size).toBe(1);
    expect(balance(MARTA)).toBe(8200);
    later(11 * MINUTE);
    expect(await comida().settleIntents()).toBe(0);
    expect(balance(MARTA)).toBe(8200);
  });
});

describe('Reclamaciones con y sin revisión (SEG-03)', () => {
  test('una parte del pedido se devuelve al momento una vez; lo siguiente lo revisa el local', async () => {
    const [first, second] = [await order(), await order()];
    later(2 * HOUR);
    const flan = { reason: 'llego-mal' as const, items: [1], text: 'Aplastado' };
    expect((await comida().orders.report(MARTA, first.id, flan)).refundedCents).toBe(400);
    const waiting = await comida().orders.report(MARTA, second.id, flan);
    expect(waiting).toMatchObject({ refundedCents: 0, issue: { status: 'revision' } });

    // El local ve qué plato se reclama y cuánto es; aceptarlo devuelve eso, no todo el pedido.
    const panel = await comida().owners.panel(LAIA, venueId);
    expect(panel.claims).toMatchObject([
      { reason: 'llego-mal', items: [{ name: 'Flan', quantity: 1 }], refundCents: 400 },
    ]);
    expect(JSON.stringify(panel)).not.toContain(MARTA);
    await comida().owners.answerClaim(LAIA, second.id, true);
    expect((await comida().orders.get(MARTA, second.id)).refundedCents).toBe(400);
    expect(balance(MARTA)).toBe(10_000 - 2 * 1800 + 2 * 400);
  });

  test('reclamar todos los platos se revisa siempre, y soporte sabe si el local dijo que no', async () => {
    const { id } = await order();
    later(2 * HOUR);
    const all = { reason: 'falta-algo' as const, items: [0, 1], text: '' };
    const reported = await comida().orders.report(MARTA, id, all);
    expect(reported.issue).toMatchObject({ refundCents: 0, status: 'revision' });
    await comida().owners.answerClaim(LAIA, id, false);
    expect(await comida().orders.claims('soporte')).toMatchObject([
      { orderId: id, denied: true, refundCents: 1600 },
    ]);
    await comida().orders.answerClaim('soporte', id, true);
    // El envío sí llegó: no vuelve.
    expect(balance(MARTA)).toBe(10_000 - 200);
  });
});

describe('Liquidaciones y disputas (SEG-02)', () => {
  test('un pedido en revisión no se paga al local hasta que se decide', async () => {
    env.wallet.balances.set(LAIA, 0);
    const disputed = await order();
    const fine = await order(POL);
    later(2 * HOUR);
    await comida().orders.report(MARTA, disputed.id, { reason: 'no-llego', items: [], text: '' });
    later(25 * HOUR);
    expect(await pending()).toEqual({ orders: 1, netCents: 1440 });
    await comida().settlements.settle(LAIA, venueId);
    await expect(comida().assertSettled(LAIA)).rejects.toMatchObject({ code: 'ORDERS_OPEN' });

    await comida().orders.answerClaim('revision', disputed.id, true);
    expect(balance(MARTA)).toBe(10_000);
    expect(await pending()).toEqual({ orders: 0, netCents: 0 });
    expect(balance(LAIA)).toBe(1440);
    // Lo ya liquidado no se puede reclamar.
    expect((await comida().orders.get(POL, fine.id)).canReport).toBe(false);
    await comida().assertSettled(LAIA);
  });

  test('cancelar a tiempo no es una venta; cancelar con la comida en cocina, sí', async () => {
    const [early, late] = [await order(), await order()];
    await comida().orders.cancel(MARTA, early.id);
    later(5 * MINUTE);
    await comida().orders.cancel(MARTA, late.id);
    expect(await pending()).toEqual({ orders: 1, netCents: 1440 });
  });
});

describe('Envío de un pedido de grupo (SEG-06)', () => {
  test('quien pagó el envío no lo recupera si el reparto se hace igual; si no queda nadie, sí', async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'domicilio',
      address: HOME,
    });
    const payer = await order(MARTA, { groupId: group.id });
    const other = await order(POL, { groupId: group.id, expectedTotalCents: 1600 });
    expect((await comida().orders.get(MARTA, payer.id)).cancellation.refundCents).toBe(1600);
    await comida().orders.cancel(MARTA, payer.id);
    expect(balance(MARTA)).toBe(10_000 - 200);
    await comida().orders.cancel(POL, other.id);
    expect(balance(POL)).toBe(10_000);

    const alone = await order(POL, { groupId: group.id });
    await comida().orders.cancel(POL, alone.id);
    expect(balance(POL)).toBe(10_000);
  });
});

describe('Lo que se ve antes de pagar (SEG-05, SEG-14)', () => {
  test('si cambian los alérgenos de un plato, el pedido no se cobra sin verlos', async () => {
    const seen = { allergens: STEW.allergens, traces: STEW.traces };
    const items = [{ dishId: stewId, quantity: 1, note: '', seen }];
    const change = { items, mode: 'recoger' as const, expectedTotalCents: 1200 };
    await order(MARTA, change);
    await comida().owners.updateDish(LAIA, stewId, { ...STEW, allergens: ['gluten', 'sulfitos'] });
    await expect(order(MARTA, change)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(balance(MARTA)).toBe(8800);
  });

  test('quien lleva el local no se compra a sí mismo', async () => {
    env.wallet.balances.set(LAIA, 10_000);
    await expect(order(LAIA)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('Baja con dinero pendiente (EST-45)', () => {
  const open = { code: 'ORDERS_OPEN' };

  test('no se cierra la cuenta con un pedido en marcha, una disputa o ventas por cobrar', async () => {
    env.wallet.balances.set(LAIA, 0);
    await comida().assertSettled(MARTA);
    await comida().assertSettled(LAIA);
    const { id } = await order();
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject(open);
    await expect(comida().assertSettled(LAIA)).rejects.toMatchObject(open);
    later(2 * HOUR);
    await comida().assertSettled(MARTA);
    await comida().orders.report(MARTA, id, { reason: 'no-llego', items: [], text: '' });
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject(open);
    await comida().owners.answerClaim(LAIA, id, false);
    await comida().orders.answerClaim('soporte', id, false);
    await comida().assertSettled(MARTA);
    await expect(comida().closeVenue(LAIA, venueId)).rejects.toMatchObject(open);
    later(25 * HOUR);
    await comida().settlements.settle(LAIA, venueId);
    await comida().assertSettled(LAIA);
    await comida().closeVenue(LAIA, venueId);
    expect(await comida().owners.list(LAIA)).toEqual([]);
  });

  test('una devolución que falló también cuenta, y un intento sin saldo no', async () => {
    env.wallet.balances.set(POL, 0);
    await expect(order(POL)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    await comida().assertSettled(POL);
    const { id } = await order();
    env.wallet.failNextRefund = true;
    await expect(comida().orders.cancel(MARTA, id)).rejects.toMatchObject({ code: 'INTERNAL' });
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject(open);
    await comida().settleRefunds();
    await comida().assertSettled(MARTA);
  });
});
