import {
  DishInputSchema,
  AUTO_REFUNDS_PER_VENUE,
  FOOD_LIST_ITEMS_MAX,
  GROUP_PARTS_EACH,
  GROUP_PARTS_MAX,
  MENU_DISHES_MAX,
  ORDERS_CANCELLED_MAX,
  OwnedRestaurantInputSchema,
  RESERVATIONS_DROPPED_MAX,
  dietClashes,
  type DishInput,
  type FoodList,
  type OwnedRestaurantInput,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { startOfDay } from '../localtime';
import { setupComida } from '../testing';

/** Un local por dentro: datos, carta, cocina, mesas, avisos y lo que se ve cuando cierra. */

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const POL = '01900000-0000-7000-8000-000000000003';
const LUCIA = '01900000-0000-7000-8000-000000000004';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TOMORROW = '2026-12-22';

const HOUSE: OwnedRestaurantInput = {
  name: 'Casa Laia',
  cuisine: 'mediterranea',
  priceLevel: 2,
  description: 'Cocina de mercado',
  address: 'Carrer de Baix 3',
  prepMinutes: 20,
  delivery: true,
  pickup: true,
  deliveryFeeCents: 0,
  opensAt: '00:00',
  closesAt: '00:00',
  seats: 12,
};
const STEW: DishInput = {
  section: 'Platos',
  name: 'Fricandó',
  description: '',
  priceCents: 1200,
  allergens: ['gluten'],
  traces: [],
  diets: [],
};

let env: Awaited<ReturnType<typeof setupComida>>;
let venueId: string;
let stewId: string;
const comida = () => env.comida;
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};

beforeEach(async () => {
  env = await setupComida();
  for (const id of [MARTA, POL, LUCIA]) env.wallet.balances.set(id, 50_000);
  venueId = (await comida().owners.create(LAIA, HOUSE)).id;
  stewId = (await comida().owners.addDish(LAIA, venueId, STEW)).id;
});
afterEach(() => env.close());

const order = (groupId?: string, who = MARTA) =>
  comida().orders.create(who, {
    restaurantId: venueId,
    mode: 'domicilio',
    items: [{ dishId: stewId, quantity: 1, note: 'Alergia a los frutos secos' }],
    address: 'Carrer Major 14',
    instructions: '',
    contactless: false,
    expectedTotalCents: 1200,
    idempotencyKey: uuidv7(),
    ...(groupId ? { groupId } : {}),
  });
const book = (who: string, time: string, partySize = 2, date = TOMORROW) =>
  comida().reservations.create(who, {
    restaurantId: venueId,
    date,
    time,
    partySize,
    occasion: 'ninguna',
    notes: '',
  });
/** Otra persona con saldo. */
const guest = (i: number) => {
  const id = `01900000-0000-7000-8000-0000000001${String(i).padStart(2, '0')}`;
  env.wallet.balances.set(id, 50_000);
  return id;
};
const panel = () => comida().panel.of(LAIA, venueId);
const notices = async (accountId: string) =>
  (await comida().center.notices!({ accountId, sessionId: '' })).map((notice) => notice.kind);

describe('Ficha y carta (COM-23, COM-28)', () => {
  test('una dieta que sus alérgenos desmienten no se publica, ni un nombre engañoso', () => {
    const clash = (change: Partial<DishInput>) => dietClashes({ ...STEW, ...change });
    expect(clash({ diets: ['sin-gluten', 'vegano'] })).toEqual(['sin-gluten']);
    expect(clash({ allergens: [], traces: ['gluten'], diets: ['sin-gluten'] })).toEqual([
      'sin-gluten',
    ]);
    expect(clash({ allergens: ['huevos'], diets: ['vegano', 'vegetariano'] })).toEqual(['vegano']);
    expect(clash({ allergens: [], traces: ['pescado'], diets: ['vegano'] })).toEqual([]);
    expect(DishInputSchema.safeParse({ ...STEW, diets: ['sin-gluten'] }).success).toBe(false);
    expect(DishInputSchema.parse({ ...STEW, allergens: ['gluten', 'gluten'] }).allergens).toEqual([
      'gluten',
    ]);
    for (const name of ['LUMEN Kitchen', 'Lu\u200Bmen', '\u200B\u200B\u200B']) {
      expect(OwnedRestaurantInputSchema.safeParse({ ...HOUSE, name }).success).toBe(false);
    }
  });

  test('buscar no distingue acentos, mira cada palabra y entiende cocina y dieta', async () => {
    const names = async (q: string) =>
      (await comida().restaurants.list({ q }, MARTA)).map((card) => card.name);
    expect(await names('FRICANDO')).toEqual(['Casa Laia']);
    expect(await names('laia fricandó')).toEqual(['Casa Laia']);
    expect(await names('mediterránea')).toContain('Casa Laia');
    expect(await names('sin gluten')).toEqual(await names('sin-gluten'));
    expect(await names('sin gluten')).not.toHaveLength(0);
    expect(await names('laia sushi')).toEqual([]);
  });

  test('la lista se ordena entera en el servidor, con los abiertos delante', async () => {
    const sorted = (sort: 'valoracion' | 'precio' | 'rapidez') =>
      comida().restaurants.list({ sort }, MARTA);
    await order();
    later(2 * HOUR);
    await comida().reviews.save(MARTA, venueId, { stars: 5, text: '' });
    expect((await sorted('valoracion'))[0]!.id).toBe(venueId);
    for (const [sort, value] of [
      ['precio', 'priceLevel'],
      ['rapidez', 'prepMinutes'],
    ] as const) {
      const open = (await sorted(sort)).filter((one) => one.open).map((one) => one[value]);
      expect(open.length).toBeGreaterThan(2);
      expect(open).toEqual([...open].sort((a, b) => a - b));
    }
  });

  test('guardar dos veces lo mismo por un fallo de red no lo duplica', async () => {
    const soup = { ...STEW, name: 'Sopa' };
    const first = await comida().owners.addDish(LAIA, venueId, soup);
    expect((await comida().owners.addDish(LAIA, venueId, soup)).id).toBe(first.id);
    later(3 * MINUTE);
    expect((await comida().owners.addDish(LAIA, venueId, soup)).id).not.toBe(first.id);
    const corner = { ...HOUSE, address: 'Carrer de la Pau 9' };
    const venue = await comida().owners.create(POL, corner);
    expect((await comida().owners.create(POL, corner)).id).toBe(venue.id);
    await comida().lists.create(MARTA, 'Cenas');
    expect(await comida().lists.create(MARTA, 'Cenas')).toHaveLength(1);
  });

  test('en la carta caben 80 platos a la venta; los retirados no cuentan', async () => {
    for (let i = 1; i < MENU_DISHES_MAX; i++) {
      await comida().owners.addDish(LAIA, venueId, { ...STEW, name: `Plato ${i}` });
    }
    const another = () => comida().owners.addDish(LAIA, venueId, { ...STEW, name: 'Otro' });
    await expect(another()).rejects.toMatchObject({ code: 'CONFLICT' });
    await comida().owners.setDishAvailable(LAIA, stewId, false);
    await another();
  });

  test('en una lista cabe un máximo de locales, y borrada no admite más', async () => {
    const [{ id }] = (await comida().lists.create(MARTA, 'Todos')) as [FoodList];
    const row = `(gen_random_uuid(), 'x', 'pizza', 1, '', '', 1, 0, true, true, 0, 0, 0)`;
    const { rows } = await env.client.query<{ id: string }>(
      `insert into comida.restaurants (id, name, cuisine, price_level, description, address,
         prep_minutes, delivery_fee_cents, delivery, pickup, opens_at, closes_at, position)
       values ${Array.from({ length: FOOD_LIST_ITEMS_MAX }, () => row).join(',')} returning id`,
    );
    for (const venue of rows) await comida().lists.setItem(MARTA, id, venue.id, true);
    const oneMore = () => comida().lists.setItem(MARTA, id, venueId, true);
    await expect(oneMore()).rejects.toMatchObject({ code: 'CONFLICT' });
    await comida().lists.remove(MARTA, id);
    await expect(oneMore()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('un grupo admite un máximo de partes', async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'domicilio',
      address: 'Carrer Major 14',
    });
    // Una sola persona no puede quedarse con el sitio de las demás (R4A-07).
    for (let i = 0; i < GROUP_PARTS_EACH; i++) await order(group.id);
    await expect(order(group.id)).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    for (let i = GROUP_PARTS_EACH; i < GROUP_PARTS_MAX; i++) await order(group.id, guest(i));
    await expect(order(group.id, POL)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('en pausa no entran pedidos, pero el local se sigue viendo y se puede reservar', async () => {
    await expect(comida().owners.setPaused(MARTA, venueId, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.setPaused(LAIA, venueId, true);
    expect((await panel()).restaurant).toMatchObject({ open: false, paused: true });
    expect((await comida().restaurants.get(venueId, MARTA)).open).toBe(false);
    await expect(order()).rejects.toMatchObject({ code: 'CONFLICT' });
    await book(MARTA, '21:00');
    await comida().owners.setPaused(LAIA, venueId, false);
    expect((await panel()).restaurant).not.toHaveProperty('paused');
    await order();
  });

  test('un plato borrado sale de la carta y el pedido ya hecho conserva su nombre', async () => {
    const { id } = await order();
    await expect(comida().owners.removeDish(MARTA, stewId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.removeDish(LAIA, stewId);
    expect((await panel()).dishes).toEqual([]);
    expect((await comida().orders.get(MARTA, id)).items).toMatchObject([
      { name: 'Fricandó', dishId: null },
    ]);
  });
});

describe('Cocina (COM-28)', () => {
  test('primero lo que hay que preparar, del más antiguo al último, y se ve lo cancelado', async () => {
    const done = await order();
    later(2 * HOUR);
    const first = await order();
    later(1000);
    const [second, gone] = [await order(), await order()];
    await comida().orders.cancel(MARTA, gone.id);
    const { orders } = await panel();
    expect(orders.map((one) => one.id).slice(0, 2)).toEqual([first.id, second.id]);
    expect(orders.slice(2).map((one) => one.status)).toEqual(
      expect.arrayContaining(['cancelado', 'entregado']),
    );
    expect(orders.map((one) => one.id)).toContain(done.id);
  });

  test('las partes de un grupo se reconocen sin dar la llave de su enlace', async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'domicilio',
      address: 'Carrer Major 14',
    });
    await order(group.id);
    await order(group.id, POL);
    const { orders } = await panel();
    const tags = new Set(orders.map((one) => one.groupId));
    expect(tags.size).toBe(1);
    expect(JSON.stringify(orders)).not.toContain(group.id);
    await expect(comida().groups.get(LAIA, [...tags][0]!)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // Cerrado, solo lo ve quien lo abrió o tomó parte.
    await comida().groups.close(MARTA, group.id);
    expect((await comida().groups.get(POL, group.id)).open).toBe(false);
    await expect(comida().groups.get(LAIA, group.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // La dirección es de quien lo abrió: con su baja desaparece también del pedido de los demás.
    await comida().purgeAccount(MARTA);
    expect((await comida().orders.list(POL))[0]!.address).toBe('');
  });

  test('las ventas de hoy empiezan a medianoche también el día que cambia la hora', () => {
    const start = (iso: string) => startOfDay(new Date(iso)).toISOString();
    expect(start('2026-12-21T13:30:20+01:00')).toBe('2026-12-20T23:00:00.000Z');
    expect(start('2026-10-25T13:00:00+01:00')).toBe('2026-10-24T22:00:00.000Z');
    expect(start('2026-03-29T13:00:00+02:00')).toBe('2026-03-28T23:00:00.000Z');
  });
});

describe('Mesas (COM-18, COM-31)', () => {
  test('cambiar las notas vale aunque el local ya no dé esa hora; pedir más sitio, no', async () => {
    const mine = await book(MARTA, '21:00', 4);
    await comida().owners.setVenue(LAIA, venueId, {
      ...HOUSE,
      opensAt: '12:00',
      closesAt: '16:00',
    });
    const same = { date: TOMORROW, time: '21:00', partySize: 3, occasion: 'cita' as const };
    const changed = await comida().reservations.update(MARTA, mine.id, { ...same, notes: 'Trona' });
    expect(changed).toMatchObject({ partySize: 3, notes: 'Trona' });
    await expect(
      comida().reservations.update(MARTA, mine.id, { ...same, partySize: 5, notes: '' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('al cambiar una reserva sus plazas cuentan como libres, y solo las propias', async () => {
    const mine = await book(MARTA, '21:00', 10);
    const free = async (who?: string) => {
      const except = who ? { ownerId: who, reservationId: mine.id } : undefined;
      const { slots } = await comida().reservations.availability(venueId, TOMORROW, 6, except);
      return slots.find((slot) => slot.time === '21:30')!.free;
    };
    expect(await free()).toBe(false);
    expect(await free(MARTA)).toBe(true);
    await expect(free(POL)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('quien cierra de madrugada da mesa hasta las once y media', async () => {
    await comida().owners.setVenue(LAIA, venueId, {
      ...HOUSE,
      opensAt: '20:00',
      closesAt: '02:00',
    });
    const { slots } = await comida().reservations.availability(venueId, TOMORROW, 2);
    expect(slots.map((slot) => slot.time)).toEqual([
      '20:00',
      '20:30',
      '21:00',
      '21:30',
      '22:00',
      '22:30',
      '23:00',
      '23:30',
    ]);
  });

  test('las de hoy que ya han pasado no gastan el tope, y no se espera un sitio imposible', async () => {
    for (const time of ['14:00', '14:30']) await book(MARTA, time, 2, '2026-12-21');
    for (const day of ['23', '24', '25']) await book(MARTA, '14:00', 2, `2026-12-${day}`);
    await expect(book(MARTA, '21:00')).rejects.toMatchObject({ code: 'RESERVATIONS_LIMIT' });
    later(3 * HOUR);
    expect((await book(MARTA, '21:00')).status).toBe('confirmada');
    await comida().owners.setVenue(LAIA, venueId, { ...HOUSE, seats: 4 });
    await expect(
      comida().waitlist.join(POL, {
        restaurantId: venueId,
        date: TOMORROW,
        time: '13:00',
        partySize: 6,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('la lista de espera tiene su propio tope, con un motivo que la app sabe explicar', async () => {
    await comida().owners.setVenue(LAIA, venueId, { ...HOUSE, seats: 2 });
    const times = ['13:00', '15:30', '18:00', '20:30', '23:00'];
    const wait = (who: string, time: string, date = TOMORROW, partySize = 2) =>
      comida().waitlist.join(who, { restaurantId: venueId, date, time, partySize });
    for (const [i, time] of times.entries()) {
      await book([LUCIA, POL, LAIA][Math.floor(i / 2)]!, time, 2, '2026-12-23');
    }
    for (const time of times) await wait(MARTA, time, '2026-12-23');
    // Decir otra vez cuántos son en una de ellas no gasta otra (R5B-06).
    expect(await wait(MARTA, times[0]!, '2026-12-23', 1)).toMatchObject([
      { partySize: 1 },
      {},
      {},
      {},
      {},
    ]);
    await book(POL, '14:00');
    await expect(wait(MARTA, '14:00')).rejects.toMatchObject({ code: 'RESERVATIONS_LIMIT' });
  });

  test('dos mesas al día por local, y ninguna más si el local ya le ha cancelado una (R2B-08)', async () => {
    const first = await book(MARTA, '14:00');
    await book(MARTA, '18:00');
    await expect(book(MARTA, '21:00')).rejects.toMatchObject({ code: 'CONFLICT' });
    await comida().owners.cancelBooking(LAIA, first.id);
    await expect(book(MARTA, '14:00')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await book(MARTA, '14:00', 2, '2026-12-23')).status).toBe('confirmada');
  });

  test('cambiar de hora quita la espera de ese día y se lleva el descuento de ahora', async () => {
    await comida().owners.setVenue(LAIA, venueId, { ...HOUSE, seats: 2 });
    await comida().owners.setBookingDiscount(LAIA, venueId, 30);
    const mine = await book(MARTA, '14:00');
    const other = await book(POL, '21:00');
    const night = { date: TOMORROW, time: '21:00', partySize: 2 };
    await comida().waitlist.join(MARTA, { restaurantId: venueId, ...night });
    await comida().reservations.cancel(POL, other.id);
    await comida().owners.setBookingDiscount(LAIA, venueId, 0);
    const change = { ...night, occasion: 'ninguna' as const, notes: '' };
    const moved = await comida().reservations.update(MARTA, mine.id, change);
    expect(moved).toMatchObject({ time: '21:00', discountPercent: 0 });
    expect(await comida().waitlist.list(MARTA)).toEqual([]);
  });

  test('el panel marca la mesa que ya ha llegado y quita la que ha terminado (R2B-09)', async () => {
    await book(MARTA, '14:00', 2, '2026-12-21');
    const tables = async () => (await comida().panel.of(LAIA, venueId)).reservations;
    expect((await tables())[0]).not.toHaveProperty('started');
    later(HOUR + 30 * 60_000);
    expect(await tables()).toMatchObject([{ time: '14:00', started: true }]);
    later(2 * HOUR);
    expect(await tables()).toEqual([]);
  });

  test('el restaurante ve el descuento prometido en cada mesa', async () => {
    await comida().owners.setBookingDiscount(LAIA, venueId, 20);
    await book(MARTA, '14:00');
    await comida().owners.setBookingDiscount(LAIA, venueId, 0);
    await book(MARTA, '21:00');
    const { reservations } = await comida().panel.of(LAIA, venueId);
    expect(reservations.map((table) => table.discountPercent)).toEqual([20, undefined]);
  });

  test('el local anula una mesa y quien reservó se entera; al cerrar se anulan todas', async () => {
    const [mine, other] = [await book(MARTA, '14:00'), await book(MARTA, '21:00')];
    await expect(comida().owners.cancelBooking(MARTA, mine.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await comida().owners.cancelBooking(LAIA, mine.id);
    await expect(comida().owners.cancelBooking(LAIA, mine.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await notices(MARTA)).toEqual(['comida.tableCancelled']);
    await comida().waitlist.join(POL, {
      restaurantId: venueId,
      date: TOMORROW,
      time: '21:00',
      partySize: 12,
    });
    const cooking = await order(undefined, POL);
    await comida().purgeAccount(LAIA);
    // Nadie espera ya una mesa allí, y lo que estaba en cocina se devuelve.
    expect(await comida().waitlist.list(POL)).toEqual([]);
    expect(await comida().orders.get(POL, cooking.id)).toMatchObject({
      rejected: true,
      refundedCents: 1200,
    });
    // El local ya no sale, pero sus reservas se siguen viendo, anuladas.
    const list = await comida().reservations.list(MARTA);
    expect(list.map(({ id }) => id).sort()).toEqual([mine.id, other.id].sort());
    expect(list.every((one) => one.status === 'cancelada' && one.byVenue)).toBe(true);
  });
});

describe('Avisos y copia de datos (TRV-04, NUC-13)', () => {
  test('el local sabe de cada pedido y reclamación; el cliente, de lo que se decide', async () => {
    const [kept, refused] = [await order(), await order()];
    expect(await notices(LAIA)).toEqual(['comida.order']);
    await comida().owners.rejectOrder(LAIA, refused.id);
    expect(await notices(MARTA)).toEqual(['comida.rejected']);
    later(2 * HOUR);
    await comida().claims.report(MARTA, kept.id, { reason: 'no-llego', items: [], text: '' });
    expect(await notices(LAIA)).toEqual(['comida.claim']);
    await comida().owners.answerClaim(LAIA, kept.id, { refund: true });
    expect(await notices(MARTA)).toEqual(['comida.rejected']);
    later(8 * 24 * HOUR);
    expect(await notices(MARTA)).toEqual([]);
  });

  test('cambiar una reseña quita la respuesta que contestaba a la de antes', async () => {
    await order();
    later(2 * HOUR);
    const save = (stars: number) =>
      comida().reviews.save(MARTA, venueId, { stars, text: 'Muy rico.' });
    const reply = async () => (await comida().reviews.list(venueId, MARTA)).reviews[0]!.reply;
    const { reviews } = await save(5);
    await comida().owners.reply(LAIA, reviews[0]!.id, '¡Gracias!');
    await save(5);
    expect(await reply()).toBe('¡Gracias!');
    await save(1);
    expect(await reply()).toBeNull();
  });

  test('la copia trae reseñas, recomendaciones, grupos y los locales propios', async () => {
    await order();
    later(2 * HOUR);
    await comida().reviews.save(MARTA, venueId, { stars: 5, text: 'Muy rico.' });
    await comida().restaurants.setRecommended(MARTA, venueId, true);
    await comida().groups.create(MARTA, { restaurantId: venueId, mode: 'recoger', address: '' });
    expect(await comida().exportAccount(MARTA)).toMatchObject({
      reviews: [{ restaurant: 'Casa Laia', stars: 5 }],
      recommendations: [{ restaurant: 'Casa Laia' }],
      groupOrders: [{ restaurant: 'Casa Laia', mode: 'recoger' }],
    });
    expect(await comida().exportAccount(LAIA)).toMatchObject({
      ownRestaurants: [{ name: 'Casa Laia' }],
    });
  });

  test('sin permiso para usar los pedidos, «Para ti» son los destacados de todo el mundo', async () => {
    await order();
    const personal = await comida().home.modules(MARTA);
    env.discreet.add(MARTA);
    const neutral = await comida().home.modules(MARTA);
    const nobody = await comida().home.modules(POL);
    expect(personal.forYou.every((card) => card.cuisine === 'mediterranea')).toBe(true);
    expect(neutral.forYou.map((card) => card.id)).toEqual(nobody.forYou.map((card) => card.id));
    expect(neutral.again.map((card) => card.id)).toEqual([venueId]);
  });
});

describe('Quien usa Comida para hacer daño (ronda 4)', () => {
  const cancelled = async (who: string, groupId?: string) => {
    const { id } = await order(groupId, who);
    await comida().orders.cancel(who, id);
  };
  const reviewed = async (who = MARTA) => {
    await order(undefined, who);
    later(2 * HOUR);
    const { reviews } = await comida().reviews.save(who, venueId, { stars: 1, text: 'Frío.' });
    return reviews.find((review) => review.mine)!.id;
  };

  test('los pedidos cancelados no echan de la cocina a los de verdad (R4A-01)', async () => {
    const real = await order();
    await env.client.query(
      `insert into comida.orders select (jsonb_populate_record(o, jsonb_build_object(
         'id', gen_random_uuid(), 'idempotency_key', gen_random_uuid(), 'cancelled_at', o.created_at
       ))).* from comida.orders o, generate_series(1, 210)`,
    );
    const { orders } = await panel();
    expect(orders[0]!.id).toBe(real.id);
    expect(orders).toHaveLength(11);
  });

  test('pedir y cancelar en bucle en un mismo local se acaba, y solo en ese día', async () => {
    for (let i = 0; i < ORDERS_CANCELLED_MAX; i++) await cancelled(MARTA);
    const balance = env.wallet.balance(MARTA);
    await expect(order()).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    expect(env.wallet.balance(MARTA)).toBe(balance);
    await order(undefined, POL);
    later(25 * HOUR);
    await order();
  });

  test('lo que rechaza el local no cuenta como cancelado por el cliente', async () => {
    for (let i = 0; i < ORDERS_CANCELLED_MAX; i++)
      await comida().owners.rejectOrder(LAIA, (await order()).id);
    await order();
  });

  test('entrar en un grupo y cancelar no deja ver dónde vive quien lo abrió (R4A-02)', async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'domicilio',
      address: 'Carrer Secret 41',
    });
    await cancelled(POL, group.id);
    const guestPart = await order(group.id, LUCIA);
    const hostPart = await order(group.id);
    await comida().groups.close(MARTA, group.id);
    await expect(comida().groups.get(POL, group.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await comida().orders.list(POL))[0]!.address).toBe('');
    // Quien sigue dentro la ve mientras espera su parte; después, solo quien abrió el grupo.
    expect((await comida().groups.get(LUCIA, group.id)).address).toBe('Carrer Secret 41');
    later(3 * HOUR);
    expect((await comida().groups.get(LUCIA, group.id)).address).toBe('');
    expect((await comida().orders.get(LUCIA, guestPart.id)).address).toBe('');
    expect((await comida().orders.get(MARTA, hostPart.id)).address).toBe('Carrer Secret 41');
    expect((await comida().groups.get(MARTA, group.id)).address).toBe('Carrer Secret 41');
  });

  test('un bloqueo cierra el grupo a la otra persona, también con el enlace (R4A-07)', async () => {
    const group = await comida().groups.create(MARTA, {
      restaurantId: venueId,
      mode: 'recoger',
      address: '',
    });
    await comida().groups.get(POL, group.id);
    env.blocks.push([MARTA, POL]);
    await expect(comida().groups.get(POL, group.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(order(group.id, POL)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(env.wallet.balance(POL)).toBe(50_000);
  });

  test('la respuesta del local se denuncia y se retira sola: la reseña se queda (R4A-03)', async () => {
    const id = await reviewed();
    const { moderation, owners, reviews } = comida();
    await expect(moderation.reported('respuesta', MARTA, id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await owners.reply(LAIA, id, 'Te voy a buscar');
    await expect(moderation.reported('respuesta', LAIA, id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await moderation.reported('respuesta', MARTA, id)).toMatchObject({
      accountId: LAIA,
      text: 'Te voy a buscar',
    });
    expect(await moderation.ownerOf('respuesta', id)).toEqual({ accountId: LAIA });
    expect(await moderation.evidence('respuesta', id, [])).toMatchObject({
      text: 'Te voy a buscar',
      about: 'Casa Laia · 1 de 5 estrellas. Contesta a: «Frío.»',
    });
    await moderation.remove('respuesta', id);
    const seen = await reviews.list(venueId, MARTA);
    expect(seen).toMatchObject({ rating: { count: 1 }, reviews: [{ text: 'Frío.', reply: null }] });
    await expect(owners.reply(LAIA, id, 'Otra vez')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.restore('respuesta', id);
    expect((await reviews.list(venueId, MARTA)).reviews[0]!.reply).toBe('Te voy a buscar');
  });

  test('el equipo sabe si una reseña la denuncia el propio restaurante', async () => {
    const id = await reviewed();
    const { moderation } = comida();
    const told = async (who: string) => {
      const { sourceId } = await moderation.reported('resena', who, id);
      return (await moderation.evidence('resena', id, sourceId ? [sourceId] : [])).told;
    };
    expect(await told(LAIA)).toEqual(['La denuncia el propio restaurante.']);
    expect(await told(POL)).toEqual([]);
  });

  test('un local y una lista compartida se denuncian, y el equipo ve lo que dicen (R4A-04)', async () => {
    const { lists, moderation } = comida();
    const [list] = await lists.create(MARTA, 'Sitios para ir');
    const gone = { code: 'NOT_FOUND' };
    await expect(moderation.reported('lista', POL, list!.id)).rejects.toMatchObject(gone);
    await lists.setShared(MARTA, list!.id, true);
    expect(await moderation.reported('lista', POL, list!.id)).toMatchObject({ accountId: MARTA });
    expect(await moderation.reported('local', POL, venueId)).toMatchObject({ accountId: LAIA });
    await expect(moderation.reported('local', LAIA, venueId)).rejects.toMatchObject(gone);
    expect((await moderation.evidence('cuenta', venueId, [])).text).toBe(
      'Casa Laia\n\nCarrer de Baix 3\n\nCocina de mercado\n\nFricandó',
    );
    expect((await moderation.evidence('cuenta', list!.id, [])).text).toBe('Sitios para ir');
    // Con una medida, su lista deja de abrirse para los demás.
    env.inactive.add(MARTA);
    await expect(lists.get(POL, list!.id)).rejects.toMatchObject(gone);
    expect((await lists.get(MARTA, list!.id)).mine).toBe(true);
  });

  test('las reseñas de una cuenta con una medida dejan de contar en la nota (R4A-05)', async () => {
    await reviewed();
    await order(undefined, POL);
    later(2 * HOUR);
    await comida().reviews.save(POL, venueId, { stars: 5, text: '' });
    const rating = async () => (await comida().restaurants.get(venueId, LUCIA)).rating;
    expect(await rating()).toEqual({ average: 3, count: 2 });
    await comida().reviews.setAuthorOut(MARTA, true);
    expect(await rating()).toEqual({ average: 5, count: 1 });
    await comida().reviews.setAuthorOut(MARTA, false);
    expect(await rating()).toEqual({ average: 3, count: 2 });
  });

  const claim = async (who: string) => {
    const { id } = await comida().orders.create(who, {
      restaurantId: venueId,
      mode: 'recoger',
      items: [stewId, stewId].map((dishId) => ({ dishId, quantity: 1, note: '' })),
      address: '',
      instructions: '',
      contactless: false,
      expectedTotalCents: 2400,
      idempotencyKey: uuidv7(),
    });
    later(HOUR);
    const said = { reason: 'falta-algo', items: [0], text: 'Faltaba uno' } as const;
    return comida().claims.report(who, id, { ...said, items: [...said.items] });
  };

  test('con muchas cuentas tampoco se come gratis siempre en el mismo sitio (R4A-06)', async () => {
    for (let i = 0; i < AUTO_REFUNDS_PER_VENUE; i++)
      expect((await claim(guest(i))).issue).toMatchObject({ refundCents: 1200 });
    // El restaurante ve por qué se le ha descontado cada una.
    expect((await panel()).orders[0]).toMatchObject({
      returnedCents: 1200,
      complaint: { reason: 'falta-algo', text: 'Faltaba uno' },
    });
    expect((await claim(guest(50))).issue).toMatchObject({ refundCents: 0, status: 'revision' });
    later(31 * 24 * HOUR);
    expect((await claim(guest(51))).issue).toMatchObject({ refundCents: 1200 });
  });

  test('si quien lleva el local no puede entrar, la reclamación va a soporte sin esperar (R4B-02)', async () => {
    const lost = async () => {
      const { id } = await order();
      later(2 * HOUR);
      const said = { reason: 'no-llego', items: [], text: '' } as const;
      return () => comida().claims.report(MARTA, id, { ...said, items: [] });
    };
    const before = await lost();
    expect((await before()).issue!.status).toBe('revision');
    const after = await lost();
    env.inactive.add(LAIA);
    expect((await after()).issue!.status).toBe('soporte');
    expect(await comida().escalateClaims()).toBe(1);
    expect(await comida().claims.list('soporte')).toHaveLength(2);
  });

  test('lo pagado dice dónde se recoge aunque el local ya no se enseñe (R4B-02)', async () => {
    const { id, venueAddress } = await comida().orders.create(MARTA, {
      restaurantId: venueId,
      mode: 'recoger',
      items: [{ dishId: stewId, quantity: 1, note: '' }],
      address: '',
      instructions: '',
      contactless: false,
      expectedTotalCents: 1200,
      idempotencyKey: uuidv7(),
    });
    expect(venueAddress).toBe('Carrer de Baix 3');
    env.inactive.add(LAIA);
    expect((await comida().orders.get(MARTA, id)).venueAddress).toBe('Carrer de Baix 3');
  });

  test('soltar y coger la misma mesa una y otra vez se acaba (R4A-08)', async () => {
    for (let i = 0; i < RESERVATIONS_DROPPED_MAX; i++) {
      const { id } = await book(MARTA, '20:30');
      await comida().reservations.cancel(MARTA, id);
    }
    await expect(book(MARTA, '20:30')).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    await book(MARTA, '20:30', 2, '2026-12-23');
    await book(POL, '20:30');
  });

  test('soporte corrige un «no» dado por error mientras no se haya liquidado (R4A-10)', async () => {
    const { id } = await order();
    later(2 * HOUR);
    const { claims, orders } = comida();
    await claims.report(MARTA, id, { reason: 'no-llego', items: [], text: '' });
    await claims.answer('revision', id, false);
    await claims.answer('soporte', id, false, { answer: 'Consta entregado.' });
    expect(await claims.list('denegada')).toMatchObject([{ answer: 'Consta entregado.' }]);
    await claims.reopen(id);
    await expect(claims.reopen(id)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await orders.get(MARTA, id)).issue).toMatchObject({ status: 'soporte' });
    await claims.answer('soporte', id, true);
    expect(env.wallet.balance(MARTA)).toBe(50_000);
  });

  test('las respuestas a reseñas salen en la copia de quien vende y se van con su cuenta (R4B-03)', async () => {
    const id = await reviewed();
    await comida().owners.reply(LAIA, id, 'Llámame al 600');
    expect(await comida().exportAccount(LAIA)).toMatchObject({
      reviewReplies: [{ restaurant: 'Casa Laia', reply: 'Llámame al 600' }],
    });
    await comida().purgeAccount(LAIA);
    const { rows } = await env.client.query('select reply from comida.reviews');
    expect(rows).toEqual([{ reply: null }]);
    await expect(comida().reviews.list(venueId, MARTA)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
