import {
  DISH_PRICE_MAX_CENTS,
  type DishInput,
  type OrderCreate,
  type OwnedRestaurantInput,
} from '@lumen/contracts';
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
  const failedOrder = async (code = 'CONFLICT') => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'domicilio',
      address: HOME,
    });
    const charge = env.wallet.charge.bind(env.wallet);
    env.wallet.charge = async (...args) => {
      env.wallet.charge = charge;
      await comida().groups.close(MARTA, group.id);
      return charge(...args);
    };
    const input = meal({ groupId: group.id });
    await expect(comida().orders.create(MARTA, input)).rejects.toMatchObject({ code });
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
    const input = await failedOrder('INTERNAL');
    expect(balance(MARTA)).toBe(8200);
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

describe('Pagos de los que no llegó la respuesta (ROB-04)', () => {
  /** Ejecuta `job` cuando el cobro ya ha salido y el pedido aún no se ha guardado. */
  const afterCharge = (job: () => Promise<unknown>) => {
    const charge = env.wallet.charge.bind(env.wallet);
    env.wallet.charge = async (...args) => {
      env.wallet.charge = charge;
      const movement = await charge(...args);
      await job();
      return movement;
    };
  };

  test('si se perdió la respuesta, la limpieza lo devuelve y esa clave ya no hace otro pedido', async () => {
    const lost = meal();
    env.wallet.loseNextChargeReply = true;
    await expect(order(MARTA, lost)).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(balance(MARTA)).toBe(10_000 - 1800);
    later(11 * MINUTE);
    expect(await comida().settleIntents()).toBe(1);
    expect(balance(MARTA)).toBe(10_000);
    // El cobro de esa clave es para siempre: repetirla sería un pedido sin pagar.
    await expect(order(MARTA, lost)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await comida().orders.list(MARTA)).toEqual([]);
    await comida().assertSettled(MARTA);
  });

  test('la limpieza de cada hora en pleno cobro no deja a nadie sin pedido y sin dinero', async () => {
    afterCharge(async () => {
      later(11 * MINUTE);
      await comida().settleIntents();
    });
    await expect(order()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(balance(MARTA)).toBe(10_000);
    expect(await comida().settleIntents()).toBe(0);
  });

  test('un pedido cancelado no responde por el siguiente', async () => {
    const input = meal();
    const { id } = await order(MARTA, input);
    await comida().orders.cancel(MARTA, id);
    await expect(order(MARTA, input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(balance(MARTA)).toBe(10_000);
  });

  test('un cobro que llega cuando el local acaba de cerrar se devuelve', async () => {
    env.wallet.balances.set(LAIA, 0);
    afterCharge(() => comida().closeVenue(LAIA, venueId));
    await expect(order()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(balance(MARTA)).toBe(10_000);
    expect(await comida().orders.list(MARTA)).toEqual([]);
  });

  test('una devolución que falla no frena las demás, y se avisa', async () => {
    const [first, second] = [await order(), await order(POL)];
    for (const [who, { id }] of [
      [MARTA, first],
      [POL, second],
    ] as const) {
      env.wallet.failNextRefund = true;
      expect((await comida().orders.cancel(who, id)).status).toBe('cancelado');
    }
    env.wallet.failNextRefund = true;
    await expect(comida().settleRefunds()).rejects.toThrow('Han fallado 1 de 2');
    expect(await comida().settleRefunds()).toBe(1);
    expect([balance(MARTA), balance(POL)]).toEqual([10_000, 10_000]);
  });
});

describe('Reclamaciones con y sin revisión (SEG-03)', () => {
  test('una parte del pedido se devuelve al momento una vez; lo siguiente lo revisa el local', async () => {
    const [first, second] = [await order(), await order()];
    later(2 * HOUR);
    const flan = { reason: 'llego-mal' as const, items: [1], text: 'Aplastado' };
    expect((await comida().claims.report(MARTA, first.id, flan)).refundedCents).toBe(400);
    const waiting = await comida().claims.report(MARTA, second.id, flan);
    expect(waiting).toMatchObject({ refundedCents: 0, issue: { status: 'revision' } });

    // El local ve qué plato se reclama y cuánto es; aceptarlo devuelve eso, no todo el pedido.
    const panel = await comida().panel.of(LAIA, venueId);
    expect(panel.claims).toMatchObject([
      { reason: 'llego-mal', items: [{ name: 'Flan', quantity: 1 }], refundCents: 400 },
    ]);
    expect(JSON.stringify(panel)).not.toContain(MARTA);
    await comida().owners.answerClaim(LAIA, second.id, { refund: true });
    expect((await comida().orders.get(MARTA, second.id)).refundedCents).toBe(400);
    expect(balance(MARTA)).toBe(10_000 - 2 * 1800 + 2 * 400);
  });

  test('una parte que cuesta mucho se revisa aunque no sea todo el pedido (R2B-01)', async () => {
    const items = [stewId, flanId].map((dishId, i) => ({ dishId, quantity: i ? 1 : 2, note: '' }));
    const { id } = await order(MARTA, { items, expectedTotalCents: 3000 });
    later(2 * HOUR);
    const issue = { reason: 'llego-mal' as const, items: [0], text: '' };
    const reported = await comida().claims.report(MARTA, id, issue);
    expect(reported).toMatchObject({ refundedCents: 0, issue: { status: 'revision' } });
  });

  test('el local explica por qué no está de acuerdo, y ve lo que espera y lo que se ha devuelto', async () => {
    const [first, second] = [await order(), await order()];
    later(2 * HOUR);
    const flan = { reason: 'llego-mal' as const, items: [1], text: '' };
    await comida().claims.report(MARTA, first.id, flan);
    await comida().claims.report(MARTA, second.id, flan);
    const answer = 'Salió entero, tengo foto.';
    await comida().owners.answerClaim(LAIA, second.id, { refund: false, answer });
    expect(await comida().claims.list('soporte')).toMatchObject([
      { orderId: second.id, venueAnswer: answer, orderedMode: 'domicilio', venueOwnerId: LAIA },
    ]);
    const history = await comida().claims.history('ownerId', [MARTA]);
    expect([history(MARTA), history(POL)]).toEqual([
      { orders: 2, claims: 2 },
      { orders: 0, claims: 0 },
    ]);
    const panel = await comida().panel.of(LAIA, venueId);
    expect(panel.salesTodayCents).toBe(2 * 1600 - 400);
    const shown = (id: string) => panel.orders.find((row) => row.id === id);
    expect(shown(first.id)).toMatchObject({ returnedCents: 400 });
    expect(shown(second.id)).toMatchObject({ underReview: true });
    expect(await comida().settlements.list(LAIA, venueId)).toMatchObject({
      pending: { orders: 0, netCents: 0 },
      waiting: { orders: 1, netCents: 1080 },
      disputed: { orders: 1, netCents: 1440 },
    });
  });

  test('reclamar todos los platos se revisa siempre, y soporte sabe si el local dijo que no', async () => {
    const { id } = await order();
    later(2 * HOUR);
    const all = { reason: 'falta-algo' as const, items: [0, 1], text: '' };
    const reported = await comida().claims.report(MARTA, id, all);
    expect(reported.issue).toMatchObject({ refundCents: 0, status: 'revision' });
    await comida().owners.answerClaim(LAIA, id, { refund: false });
    expect(await comida().claims.list('soporte')).toMatchObject([
      { orderId: id, rejectedAt: expect.any(String), refundCents: 1600 },
    ]);
    await comida().claims.answer('soporte', id, true);
    // El envío sí llegó: no vuelve.
    expect(balance(MARTA)).toBe(10_000 - 200);
  });
});

describe('Devolver al momento, y cuándo no (SEG-03)', () => {
  const flan = { reason: 'llego-mal' as const, items: [1], text: '' };
  const claim = async () => {
    const { id } = await order();
    later(2 * HOUR);
    return comida().claims.report(MARTA, id, flan);
  };

  test('el mes sin revisión empieza a contar en la última devolución', async () => {
    expect((await claim()).refundedCents).toBe(400);
    later(29 * 24 * HOUR);
    expect((await claim()).refundedCents).toBe(0);
    later(31 * 24 * HOUR);
    expect((await claim()).refundedCents).toBe(400);
  });

  test('un plato repetido en la reclamación cuenta una vez', async () => {
    const { id } = await order();
    later(2 * HOUR);
    const twice = comida().claims.report(MARTA, id, { ...flan, items: [1, 1] });
    expect((await twice).refundedCents).toBe(400);
  });

  test('lo que ya se pagó al local lo decide soporte, aunque el local acepte', async () => {
    env.wallet.balances.set(LAIA, 0);
    const { id } = await order();
    later(2 * HOUR);
    await comida().claims.report(MARTA, id, { reason: 'no-llego', items: [], text: '' });
    // Liquidado con una versión anterior, que no esperaba a las disputas.
    await env.client.query(`update comida.orders set settlement_id = gen_random_uuid()`);
    await comida().owners.answerClaim(LAIA, id, { refund: true });
    expect(balance(MARTA)).toBe(8200);
    expect(await comida().claims.list('soporte')).toMatchObject([{ orderId: id }]);
    await comida().claims.answer('soporte', id, true);
    expect(balance(MARTA)).toBe(10_000);
  });
});

describe('Liquidaciones y disputas (SEG-02)', () => {
  test('un pedido en revisión no se paga al local hasta que se decide', async () => {
    env.wallet.balances.set(LAIA, 0);
    const disputed = await order();
    const fine = await order(POL);
    later(2 * HOUR);
    await comida().claims.report(MARTA, disputed.id, { reason: 'no-llego', items: [], text: '' });
    later(25 * HOUR);
    expect(await pending()).toEqual({ orders: 1, netCents: 1440 });
    await comida().settlements.settle(LAIA, venueId);
    await expect(comida().assertSettled(LAIA)).rejects.toMatchObject({ code: 'ORDERS_OPEN' });

    await comida().claims.answer('revision', disputed.id, true);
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
    // Las trazas también: para quien tiene alergia es lo mismo.
    await comida().owners.updateDish(LAIA, stewId, { ...STEW, traces: ['apio', 'soja'] });
    await expect(order(MARTA, change)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(balance(MARTA)).toBe(8800);
  });

  test('un plato con otro nombre tampoco se cobra, y el pedido guarda lo declarado', async () => {
    const { name, allergens, traces } = STEW;
    const seen = { name, allergens, traces, diets: [] };
    const change = {
      items: [{ dishId: stewId, quantity: 1, note: '', seen }],
      mode: 'recoger' as const,
      expectedTotalCents: 1200,
    };
    const { id } = await order(MARTA, change);
    await comida().owners.updateDish(LAIA, stewId, { ...STEW, name: 'Callos' });
    await expect(order(MARTA, change)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await comida().orders.get(MARTA, id)).items[0]).toMatchObject({
      name,
      allergens,
      traces,
    });
  });

  test('un plato que ha dejado de ser vegano tampoco se cobra (R8B-02)', async () => {
    const vegan: DishInput = { ...STEW, diets: ['vegano'] };
    await comida().owners.updateDish(LAIA, stewId, vegan);
    const { name, allergens, traces, diets } = vegan;
    const change = {
      items: [{ dishId: stewId, quantity: 1, note: '', seen: { name, allergens, traces, diets } }],
      mode: 'recoger' as const,
      expectedTotalCents: 1200,
    };
    await order(MARTA, change);
    await comida().owners.updateDish(LAIA, stewId, { ...vegan, diets: [] });
    await expect(order(MARTA, change)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('si los alérgenos cambian mientras se cobra, se devuelve el dinero (R2B-05)', async () => {
    const charge = env.wallet.charge.bind(env.wallet);
    env.wallet.charge = async (...args) => {
      const paid = await charge(...args);
      await comida().owners.updateDish(LAIA, stewId, { ...STEW, allergens: ['cacahuetes'] });
      return paid;
    };
    await expect(order()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(balance(MARTA)).toBe(10_000);
  });

  test('cancelar no devuelve menos de lo que se ha visto sin decirlo antes (R2A-01)', async () => {
    const { id, cancellation } = await order();
    later(3 * 60_000);
    await expect(comida().orders.cancel(MARTA, id, cancellation.refundCents)).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    const now = await comida().orders.get(MARTA, id);
    expect(now).toMatchObject({ status: 'en-cocina', cancellation: { refundCents: 200 } });
    expect((await comida().orders.cancel(MARTA, id, 200)).refundedCents).toBe(200);
  });

  test('un importe que no cabe en un cobro se rechaza antes de cobrar', async () => {
    const gold = await comida().owners.addDish(LAIA, venueId, {
      ...STEW,
      name: 'Trufa',
      priceCents: DISH_PRICE_MAX_CENTS,
    });
    const items = Array.from({ length: 30 }, () => ({ dishId: gold.id, quantity: 20, note: '' }));
    await expect(order(MARTA, { items })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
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
    await comida().claims.report(MARTA, id, { reason: 'no-llego', items: [], text: '' });
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject(open);
    await comida().owners.answerClaim(LAIA, id, { refund: false });
    await comida().claims.answer('soporte', id, false);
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
    await comida().orders.cancel(MARTA, id);
    await expect(comida().assertSettled(MARTA)).rejects.toMatchObject(open);
    await comida().settleRefunds();
    await comida().assertSettled(MARTA);
  });
});

describe('Una cuenta que cierra la moderación (D-272)', () => {
  const table = (who: string) =>
    comida().reservations.create(who, {
      restaurantId: venueId,
      ...{ date: '2026-12-23', time: '20:00', partySize: 2, occasion: 'ninguna', notes: '' },
    });
  const kinds = async (accountId: string) =>
    (await comida().center.notices!({ accountId, sessionId: 's' })).map(({ kind }) => kind);

  test('de quien pide: vuelve lo que la cocina no ha empezado, y el local sabe que la mesa queda libre', async () => {
    const cooking = await order();
    later(5 * MINUTE);
    const fresh = await order();
    await table(MARTA);
    await table(POL);
    await comida().cancelAccount(MARTA);
    await comida().cancelAccount(MARTA);
    expect(await comida().orders.get(MARTA, cooking.id)).toMatchObject({ status: 'en-cocina' });
    expect(await comida().orders.get(MARTA, fresh.id)).toMatchObject({ status: 'cancelado' });
    expect(await balance(MARTA)).toBe(8_200);
    expect(await comida().reservations.list(MARTA)).toMatchObject([{ status: 'cancelada' }]);
    expect(await comida().reservations.list(POL)).toMatchObject([{ status: 'confirmada' }]);
    expect(await kinds(LAIA)).toEqual(['comida.order', 'comida.booking', 'comida.bookingGone']);
  });

  test('de quien lleva el local: se devuelve lo que no ha salido y se avisa a cada cliente', async () => {
    const gone = await order(POL);
    later(40 * MINUTE);
    const cooking = await order();
    later(5 * MINUTE);
    await table(MARTA);
    await comida().cancelAccount(LAIA);
    expect(await comida().orders.get(MARTA, cooking.id)).toMatchObject({ status: 'cancelado' });
    expect(await comida().orders.get(POL, gone.id)).not.toMatchObject({ status: 'cancelado' });
    expect(await balance(MARTA)).toBe(10_000);
    expect(await kinds(MARTA)).toEqual(['comida.rejected', 'comida.tableCancelled']);
  });

  test('lo vendido se le ingresa solo al acabar el plazo, salvo si fue por estafa', async () => {
    env.wallet.balances.set(LAIA, 0);
    await order();
    env.closed.add(LAIA);
    env.held.add(LAIA);
    await comida().settleClosed();
    expect(await balance(LAIA)).toBe(0);
    later(72 * HOUR);
    await comida().settleClosed();
    expect(await balance(LAIA)).toBe(0);
    env.held.clear();
    await comida().settleClosed();
    await comida().settleClosed();
    expect(await balance(LAIA)).toBe(1_440);
  });
});
