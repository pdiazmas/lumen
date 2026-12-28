import type { OrderCreate } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { FOOD_BUSINESS, setupVenue } from '../testing';

/** Reglas que se podían quitar sin que fallara ninguna prueba (ronda 5, R5B). */

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const POL = '01900000-0000-7000-8000-000000000003';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TOMORROW = '2026-12-22';

let env: Awaited<ReturnType<typeof setupVenue>>;
const comida = () => env.comida;
const balance = (id: string) => env.wallet.balance(id);
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};
const conflict = { code: 'CONFLICT' };

beforeEach(async () => {
  env = await setupVenue(LAIA, { deliveryFeeCents: 200, priceCents: 1205 });
  env.wallet.balances.set(MARTA, 50_000).set(POL, 50_000);
});
afterEach(() => env.close());

const meal = (change: Partial<OrderCreate> = {}): OrderCreate => ({
  restaurantId: env.venueId,
  mode: 'domicilio',
  items: [{ dishId: env.stewId, quantity: 1, note: '' }],
  address: 'Carrer Major 14',
  instructions: '',
  contactless: false,
  expectedTotalCents: 1405,
  idempotencyKey: uuidv7(),
  ...change,
});
const order = (who = MARTA, change: Partial<OrderCreate> = {}) =>
  comida().orders.create(who, meal(change));
const group = () =>
  comida().groups.create(MARTA, {
    restaurantId: env.venueId,
    mode: 'domicilio',
    address: 'Carrer Nou 1',
  });
const book = (time: string, partySize: number, date = TOMORROW, who = MARTA) =>
  comida().reservations.create(who, {
    restaurantId: env.venueId,
    date,
    time,
    partySize,
    occasion: 'ninguna',
    notes: '',
  });
const settle = () => comida().settlements.settle(LAIA, env.venueId);
/** Un pedido con dirección y notas que, según quien lo hizo, no llegó. */
const undelivered = async () => {
  const { id } = await order(MARTA, {
    instructions: 'Timbre 3B',
    items: [{ dishId: env.stewId, quantity: 1, note: 'Alergia al cacahuete' }],
  });
  later(2 * HOUR);
  await comida().claims.report(MARTA, id, {
    reason: 'no-llego',
    items: [],
    text: 'Esperé en casa',
  });
  return id;
};

describe('Pagar', () => {
  test('O05: el tope de cancelados es de cada local', async () => {
    for (let i = 0; i < 3; i++) await comida().orders.cancel(MARTA, (await order()).id);
    await expect(order()).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    const other = await comida().owners.create(LAIA, { ...env.house, name: 'Can Pol' });
    const dish = await comida().owners.addDish(LAIA, other.id, env.stew);
    await order(MARTA, {
      restaurantId: other.id,
      items: [{ dishId: dish.id, quantity: 1, note: '' }],
    });
  });

  test('O08: un plato que se agota mientras se cobra no se vende', async () => {
    const charge = env.wallet.charge.bind(env.wallet);
    jest.spyOn(env.wallet, 'charge').mockImplementationOnce(async (...args) => {
      await comida().owners.setDishAvailable(LAIA, env.stewId, false);
      return charge(...args);
    });
    await expect(order()).rejects.toMatchObject(conflict);
    expect(balance(MARTA)).toBe(50_000);
  });

  test('O10: repetir la clave devuelve el pedido aunque el local ya no acepte más', async () => {
    const input = meal();
    const { id } = await comida().orders.create(MARTA, input);
    await comida().owners.setPaused(LAIA, env.venueId, true);
    expect((await comida().orders.create(MARTA, input)).id).toBe(id);
  });

  test('O15: un cobro que llega después de dos repasos también se devuelve', async () => {
    const { idempotencyKey } = meal();
    jest.spyOn(env.wallet, 'charge').mockRejectedValueOnce(new Error('sin respuesta'));
    await expect(order(MARTA, { idempotencyKey })).rejects.toThrow('sin respuesta');
    later(11 * MINUTE);
    await comida().settleIntents();
    await comida().settleIntents();
    await env.wallet.charge(MARTA, { amountCents: 1405, merchant: 'Casa Laia', idempotencyKey });
    await comida().settleIntents();
    expect(balance(MARTA)).toBe(50_000);
  });
});

describe('Grupo', () => {
  test('C05: con la comida en cocina, quien paga el envío del grupo no lo recupera', async () => {
    const { id: groupId } = await group();
    const payer = await order(MARTA, { groupId });
    await order(POL, { groupId, expectedTotalCents: 1205 });
    later(3 * MINUTE);
    expect((await comida().orders.get(MARTA, payer.id)).cancellation).toEqual({
      allowed: true,
      refundCents: 0,
    });
  });

  test('G03: dos primeras partes a la vez no pagan dos envíos', async () => {
    const { id: groupId } = await group();
    const both = await Promise.allSettled([order(MARTA, { groupId }), order(POL, { groupId })]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(balance(MARTA) + balance(POL)).toBe(100_000 - 1405);
  });

  test('S02: el envío que aún puede volver no entra en la liquidación', async () => {
    env.wallet.balances.set(LAIA, 0);
    await order(POL);
    later(48 * HOUR);
    const { id: groupId } = await group();
    const payer = await order(MARTA, { groupId });
    const last = await order(POL, { groupId, expectedTotalCents: 1205 });
    await comida().orders.cancel(MARTA, payer.id);
    await settle();
    await comida().orders.cancel(POL, last.id);
    expect(balance(MARTA)).toBe(50_000);
  });
});

describe('Cobros del local', () => {
  test('R07: lo denegado y ya pagado al local no se reabre', async () => {
    env.wallet.balances.set(LAIA, 0);
    const id = await undelivered();
    await comida().claims.answer('revision', id, false);
    await comida().claims.answer('soporte', id, false, { answer: 'Consta entregado.' });
    later(48 * HOUR);
    await settle();
    await expect(comida().claims.reopen(id)).rejects.toMatchObject(conflict);
  });

  test('S03, S06: una liquidación sin ingresar se ingresa al repetir y no deja cerrar', async () => {
    await order();
    later(48 * HOUR);
    await expect(settle()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(comida().closeVenue(LAIA, env.venueId)).rejects.toMatchObject({
      code: 'ORDERS_OPEN',
    });
    env.wallet.balances.set(LAIA, 0);
    expect(await settle()).toMatchObject({ paid: true });
    await comida().closeVenue(LAIA, env.venueId);
  });

  test('S08: el pico de la comisión es para el restaurante', async () => {
    env.wallet.balances.set(LAIA, 0);
    await order();
    later(48 * HOUR);
    expect(await settle()).toMatchObject({ commissionCents: 120, netCents: 1085 });
  });

  test('S05: lo que aún no se ha devuelto sigue contando como retenido', async () => {
    const { id } = await order();
    env.wallet.failNextRefund = true;
    await comida().orders.cancel(MARTA, id);
    expect(await comida().settlements.heldCents()).toBe(1405);
    await comida().settleRefunds();
    expect(await comida().settlements.heldCents()).toBe(0);
  });

  test('R04: lo que aceptó el local no gasta la devolución al momento', async () => {
    const report = async (reason: 'no-llego' | 'falta-algo') => {
      const two = [env.stewId, env.stewId].map((dishId) => ({ dishId, quantity: 1, note: '' }));
      const { id } = await order(MARTA, { items: two, expectedTotalCents: 2610 });
      later(2 * HOUR);
      const items = reason === 'no-llego' ? [] : [0];
      return comida().claims.report(MARTA, id, { reason, items, text: '' });
    };
    const lost = await report('no-llego');
    await comida().claims.answer('revision', lost.id, true);
    expect((await report('falta-algo')).issue).toMatchObject({ refundCents: 1205 });
  });
});

describe('Mesas', () => {
  test('M02: una persona no guarda a la vez más plazas que una mesa grande', async () => {
    await book('14:00', 8);
    await expect(book('14:30', 5)).rejects.toMatchObject(conflict);
    await book('14:30', 4);
  });

  test('M05, M06: cambiar una reserva no se salta los topes de reservar', async () => {
    await book('14:00', 8);
    const evening = await book('20:00', 8);
    const other = await book('14:00', 2, '2026-12-23');
    const { id: _id, occasion, notes, partySize } = evening;
    const move = (id: string, time: string, size: number) =>
      comida().reservations.update(MARTA, id, {
        date: TOMORROW,
        time,
        partySize: size,
        occasion,
        notes,
      });
    await expect(move(evening.id, '14:30', partySize)).rejects.toMatchObject(conflict);
    await expect(move(other.id, '17:00', 2)).rejects.toMatchObject(conflict);
  });

  test('M12: si el hueco se llena y vuelve a quedar libre, se avisa como uno nuevo', async () => {
    const seat = async () => {
      for (const i of [1, 2, 3, 4, 5]) {
        const who = `01900000-0000-7000-8000-00000000020${i}`;
        await comida().reservations.create(who, {
          restaurantId: env.venueId,
          date: TOMORROW,
          time: '21:00',
          partySize: 12,
          occasion: 'ninguna',
          notes: uuidv7(),
        });
      }
    };
    const free = () =>
      env.client.query('update comida.reservations set cancelled_at = now(), venue_closed = false');
    await seat();
    const wanted = { restaurantId: env.venueId, date: TOMORROW, time: '21:00', partySize: 2 };
    await comida().waitlist.join(POL, wanted);
    await free();
    const [first] = await comida().waitlist.openings(POL);
    await seat();
    expect(await comida().waitlist.openings(POL)).toEqual([]);
    await free();
    later(HOUR);
    const [second] = await comida().waitlist.openings(POL);
    expect(second!.since.getTime()).toBeGreaterThan(first!.since.getTime());
  });
});

describe('Baja, moderación y carta', () => {
  const reviewId = async (stars = 1) => {
    await order();
    later(2 * HOUR);
    const { reviews } = await comida().reviews.save(MARTA, env.venueId, { stars, text: 'Frío.' });
    return reviews.find(({ mine }) => mine)!.id;
  };

  test('D02: al irse quien vende se borra lo que explicó a soporte de sus clientes', async () => {
    const id = await undelivered();
    const answer = 'Se lo di en mano a Marta';
    await comida().claims.answer('revision', id, false, { restaurantId: env.venueId, answer });
    await comida().purgeAccount(LAIA);
    const { rows } = await env.client.query('select venue_answer from comida.issues');
    expect(rows).toEqual([{ venue_answer: '' }]);
  });

  test('D03: con la carta llena no vuelve a la venta un plato retirado', async () => {
    await comida().owners.setDishAvailable(LAIA, env.stewId, false);
    for (let i = 0; i < 80; i++)
      await comida().owners.addDish(LAIA, env.venueId, { ...env.stew, name: `Plato ${i}` });
    await expect(comida().owners.setDishAvailable(LAIA, env.stewId, true)).rejects.toMatchObject(
      conflict,
    );
  });

  test('V03: la reseña que escribe una cuenta con una medida no cuenta en la nota', async () => {
    env.inactive.add(MARTA);
    await reviewId();
    expect((await comida().reviews.list(env.venueId, POL)).rating).toBeNull();
  });

  test('V05: borrar una reseña que después se retira no deja escribir otra al pasar el plazo', async () => {
    const id = await reviewId();
    await comida().reviews.remove(MARTA, env.venueId);
    await comida().moderation.remove('resena', id);
    later(400 * 24 * HOUR);
    await comida().purgeExpired();
    await expect(
      comida().reviews.save(MARTA, env.venueId, { stars: 1, text: 'Otra vez.' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('X03: una baja devuelve antes el cobro que se quedó sin pedido', async () => {
    jest.spyOn(env.wallet, 'charge').mockImplementationOnce(async (who, charge) => {
      await env.wallet.charge(who, charge);
      throw new Error('sin respuesta');
    });
    await expect(order()).rejects.toThrow('sin respuesta');
    expect(balance(MARTA)).toBe(50_000 - 1405);
    await comida().purgeAccount(MARTA);
    expect(balance(MARTA)).toBe(50_000);
  });
});

describe('Plazos de borrado (R5A-02, R5A-03, R5A-11)', () => {
  const DAY = 24 * HOUR;
  const kept = async () => {
    const { rows } = await env.client.query<{ about: string }>(
      `select concat_ws('|', o.address, o.instructions, i.note, s.text) as about
         from comida.orders o join comida.order_items i on i.order_id = o.id
         left join comida.issues s on s.order_id = o.id`,
    );
    return rows.map((row) => row.about);
  };

  test('la dirección y las notas se borran a los 30 días; lo contado, 90 después de decidir', async () => {
    const id = await undelivered();
    const all = 'Carrer Major 14|Timbre 3B|Alergia al cacahuete|Esperé en casa';
    later(40 * DAY);
    await comida().purgeExpired();
    // Sigue en revisión: hace falta para decidir.
    expect(await kept()).toEqual([all]);
    await comida().claims.answer('revision', id, true);
    await comida().purgeExpired();
    expect(await kept()).toEqual(['|||Esperé en casa']);
    later(89 * DAY);
    await comida().purgeExpired();
    expect(await kept()).toEqual(['|||Esperé en casa']);
    later(2 * DAY);
    await comida().purgeExpired();
    expect(await kept()).toEqual(['|||']);
  });

  test('un pedido y un grupo recientes conservan su dirección, y los viejos no', async () => {
    const { id } = await group();
    await order(MARTA, { groupId: id });
    later(29 * DAY);
    await comida().purgeExpired();
    expect((await comida().groups.get(MARTA, id)).address).toBe('Carrer Nou 1');
    later(2 * DAY);
    await comida().purgeExpired();
    expect((await comida().groups.get(MARTA, id)).address).toBe('');
    expect((await kept())[0]).toBe('||');
  });

  test('al irse, las reservas de esa persona no se quedan', async () => {
    await book('14:00', 2);
    await comida().purgeAccount(MARTA);
    const { rows } = await env.client.query('select id from comida.reservations');
    expect(rows).toEqual([]);
  });

  test('cerrar un local para siempre borra el texto de sus reseñas', async () => {
    await order();
    later(2 * HOUR);
    await comida().reviews.save(MARTA, env.venueId, { stars: 4, text: 'Rico.' });
    later(2 * DAY);
    env.wallet.balances.set(LAIA, 0);
    await settle();
    await comida().closeVenue(LAIA, env.venueId);
    const { rows } = await env.client.query('select text from comida.reviews');
    expect(rows).toEqual([{ text: '' }]);
  });
});

describe('Lo que retira el equipo (R5A-09)', () => {
  const missing = { code: 'NOT_FOUND' };
  const listed = async () =>
    (await comida().restaurants.list({}, POL)).some((card) => card.id === env.venueId);

  test('un local retirado no se ve ni vende, y vuelve si se le da la razón', async () => {
    const placed = await order();
    await comida().moderation.remove('local', env.venueId);
    expect(await listed()).toBe(false);
    await expect(comida().restaurants.get(env.venueId, POL)).rejects.toMatchObject(missing);
    await expect(order()).rejects.toMatchObject(missing);
    await expect(book('14:00', 2)).rejects.toMatchObject(missing);
    // Lo pagado se sigue atendiendo, y quien lo lleva entra en su panel.
    expect((await comida().orders.get(MARTA, placed.id)).venueAddress).toBe('Carrer de Baix 3');
    expect(await comida().owners.list(LAIA)).toMatchObject([{ id: env.venueId, open: false }]);
    await comida().moderation.restore('local', env.venueId);
    expect(await listed()).toBe(true);
  });

  test('si otro abierto usa ya su nombre y su dirección, no vuelve hasta que se retira ese (COM-28)', async () => {
    const venue = await comida().owners.venue(LAIA, env.venueId);
    await comida().moderation.remove('local', env.venueId);
    const other = await comida().owners.create(POL, { ...venue, business: FOOD_BUSINESS });
    await expect(comida().moderation.restore('local', env.venueId)).rejects.toMatchObject({
      code: 'VENUE_EXISTS',
    });
    expect(await listed()).toBe(false);
    await comida().moderation.remove('local', other.id);
    await comida().moderation.restore('local', env.venueId);
    expect(await listed()).toBe(true);
  });

  test('una lista retirada se queda para quien la hizo y no se vuelve a compartir', async () => {
    const { lists, moderation } = comida();
    const [list] = await lists.create(MARTA, 'Para cenar');
    await lists.setShared(MARTA, list!.id, true);
    await moderation.remove('lista', list!.id);
    await expect(lists.get(POL, list!.id)).rejects.toMatchObject(missing);
    expect(await lists.get(MARTA, list!.id)).toMatchObject({ name: 'Para cenar' });
    await expect(lists.setShared(MARTA, list!.id, true)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

describe('Lo que se dice de cada cosa (ronda 5)', () => {
  test('la liquidación dice los envíos que se queda LUMEN', async () => {
    env.wallet.balances.set(LAIA, 0);
    await order();
    later(48 * HOUR);
    expect(await settle()).toMatchObject({ grossCents: 1205, shippingCents: 200 });
    const [row] = (await comida().settlements.list(LAIA, env.venueId)).settlements;
    expect(row).toMatchObject({ shippingCents: 200 });
  });

  test('cada reseña dice si viene de un pedido o de una reserva', async () => {
    await order();
    later(26 * HOUR);
    await comida().reviews.save(MARTA, env.venueId, { stars: 5, text: '' });
    await book('20:00', 2, TOMORROW, POL);
    later(24 * HOUR);
    await comida().reviews.save(POL, env.venueId, { stars: 1, text: '' });
    const { reviews } = await comida().reviews.list(env.venueId, LAIA);
    expect(reviews.map(({ stars, from }) => [stars, from])).toEqual([
      [1, 'reserva'],
      [5, 'pedido'],
    ]);
  });

  test('no se contesta a una reseña que ha cambiado desde que se leyó', async () => {
    await order();
    later(2 * HOUR);
    const { reviews } = await comida().reviews.save(MARTA, env.venueId, {
      stars: 5,
      text: 'Rico.',
    });
    const [{ id, updatedAt }] = reviews as [(typeof reviews)[0]];
    later(MINUTE);
    await comida().reviews.save(MARTA, env.venueId, { stars: 1, text: 'Me sentó mal.' });
    const reply = (seen: Date) => comida().owners.reply(LAIA, id, '¡Gracias!', seen);
    await expect(reply(new Date(updatedAt))).rejects.toMatchObject(conflict);
    await reply(env.clock.now());
  });
});
