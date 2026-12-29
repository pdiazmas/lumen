import { APP_CONTRACT, APP_CONTRACT_HEADER } from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { citasAppHarness } from '../testing/citas-app';
import { FOOD_BUSINESS } from '../testing/negocio';

const KEY = (n: number) => `01900000-0000-7000-8000-0000000004${String(n).padStart(2, '0')}`;
const OPENING = { address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true };

describe('rutas de Comida (COM-02, COM-10, COM-12, COM-23, COM-24, COM-38)', () => {
  const { start, http, user, verify, service, staffAuth, comidaClock } = citasAppHarness();

  /** Marta con cuenta de Banco y 50 € de saldo. */
  const marta = async (moderation = false) => {
    await start('', { comida: true, moderation });
    const person = await user('martasoler');
    await verify(person.auth);
    await http().post('/v1/banco/account').set(person.auth).send(OPENING).expect(201);
    await http()
      .post('/v1/banco/topups')
      .set(person.auth)
      .send({ amountCents: 5000, source: 'tarjeta', idempotencyKey: KEY(1) })
      .expect(201);
    return person;
  };
  /** Dos pizzas margarita de Forno Ponent, que no cierra y no cobra envío. */
  const pizzas = async (auth: Record<string, string>) => {
    const list = await http().get('/v1/comida/restaurants?q=forno').set(auth).expect(200);
    const id = list.body.restaurants[0].id;
    const place = await http().get(`/v1/comida/restaurants/${id}`).set(auth).expect(200);
    const dish = place.body.sections[0].dishes[0];
    expect(dish).toMatchObject({ name: 'Margarita', allergens: ['gluten', 'lacteos'] });
    return {
      restaurantId: id,
      mode: 'domicilio',
      items: [{ dishId: dish.id, quantity: 2, note: '' }],
      address: 'Carrer Major 14, 2n 1a',
      instructions: '',
      contactless: false,
      expectedTotalCents: 1780,
      idempotencyKey: KEY(2),
    };
  };

  test('pedir cobra de la cuenta de Banco una sola vez y cancelar a tiempo lo devuelve', async () => {
    const me = await marta();
    const other = await user('laiagiro');
    const body = await pizzas(me.auth);
    await http()
      .post('/v1/comida/orders')
      .set(me.auth)
      .send({ ...body, address: '' })
      .expect(400);
    await http()
      .post('/v1/comida/orders')
      .set(me.auth)
      .send({ ...body, expectedTotalCents: 1 })
      .expect(409);
    const order = await http().post('/v1/comida/orders').set(me.auth).send(body).expect(201);
    await http().post('/v1/comida/orders').set(me.auth).send(body).expect(201);
    expect(order.body).toMatchObject({ status: 'recibido', totalCents: 1780 });
    // Tras un corte se pregunta por la clave; la de otra persona no dice nada (R9B-01).
    const placed = `/v1/comida/purchases/${body.idempotencyKey}`;
    const mine = await http().get(placed).set(me.auth).expect(200);
    expect(mine.body).toEqual({ orderIds: [order.body.id] });
    const theirs = await http().get(placed).set(other.auth).expect(200);
    expect(theirs.body).toEqual({ orderIds: [] });
    const balance = async () =>
      (await http().get('/v1/banco/account').set(me.auth).expect(200)).body.account.balanceCents;
    expect(await balance()).toBe(3220);
    const movements = await http().get('/v1/banco/movements').set(me.auth).expect(200);
    expect(movements.body.movements[0]).toMatchObject({
      kind: 'compra',
      amountCents: -1780,
      concept: 'Forno Ponent',
    });

    await http().get(`/v1/comida/orders/${order.body.id}`).set(other.auth).expect(404);
    await http()
      .post(`/v1/comida/orders/${order.body.id}/cancellation`)
      .set(other.auth)
      .expect(404);
    const cancelled = await http()
      .post(`/v1/comida/orders/${order.body.id}/cancellation`)
      .set(me.auth)
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelado', refundedCents: 1780 });
    // Desde el movimiento, también el de la devolución, se llega al pedido (R8A-07).
    const [refund, charge] = (await http().get('/v1/banco/movements').set(me.auth)).body.movements;
    const place = { pillar: 'comida', kind: 'pedido', id: order.body.id };
    const originOf = (id: string) => http().get(`/v1/banco/movements/${id}/origin`).set(me.auth);
    expect((await originOf(charge.id).expect(200)).body).toEqual({ chargeId: null, place });
    expect((await originOf(refund.id).expect(200)).body).toEqual({ chargeId: charge.id, place });
    await http().get(`/v1/banco/movements/${charge.id}/origin`).set(other.auth).expect(404);
    expect(await balance()).toBe(5000);
    const list = await http().get('/v1/comida/orders').set(me.auth).expect(200);
    expect(list.body.orders).toHaveLength(1);
  });

  test('sin cuenta de Banco o sin saldo no hay pedido', async () => {
    const me = await marta();
    const noAccount = await user('laiagiro');
    const body = await pizzas(me.auth);
    await http().post('/v1/comida/orders').set(noAccount.auth).send(body).expect(404);
    const big = {
      ...body,
      items: [{ ...body.items[0], quantity: 20 }],
      expectedTotalCents: 17_800,
    };
    const res = await http().post('/v1/comida/orders').set(me.auth).send(big).expect(402);
    expect(res.body.error.code).toBe('INSUFFICIENT_FUNDS');
  });

  test('direcciones, copia de datos y pilar apagado', async () => {
    const me = await marta();
    const address = { label: 'Casa', line: 'Carrer Major 14', instructions: '', contactless: true };
    const saved = await http().post('/v1/comida/addresses').set(me.auth).send(address).expect(201);
    const list = await http().get('/v1/comida/addresses').set(me.auth).expect(200);
    expect(list.body.addresses).toEqual([saved.body]);
    const copy = await http()
      .post('/v1/privacy/export')
      .set(me.auth)
      .send({ sections: ['orders'] })
      .expect(200);
    expect(JSON.stringify(copy.body)).toContain('Carrer Major 14');
    await http().delete(`/v1/comida/addresses/${saved.body.id}`).set(me.auth).expect(204);
    await http().get('/v1/comida/restaurants').expect(401);
  });

  test('favoritos, reserva de mesa, reseña solo de clientes e incidencia solo tras la entrega', async () => {
    const me = await marta();
    const body = await pizzas(me.auth);
    const id = body.restaurantId;
    const base = `/v1/comida/restaurants/${id}`;
    await http().put(`${base}/favorite`).set(me.auth).expect(204);
    const saved = await http().get('/v1/comida/favorites').set(me.auth).expect(200);
    expect(saved.body.restaurants).toMatchObject([{ id, favorite: true, reservable: true }]);
    await http().delete(`${base}/favorite`).set(me.auth).expect(204);

    // Dos días después del reloj de las pruebas de Comida, no del de verdad.
    const date = '2026-12-23';
    await http().get(`${base}/availability?date=${date}&party=40`).set(me.auth).expect(400);
    const free = await http().get(`${base}/availability?date=${date}&party=2`).set(me.auth);
    expect(free.body.slots[0]).toEqual({ time: '12:00', free: true });
    const booking = {
      date,
      time: '21:00',
      partySize: 2,
      occasion: 'cita',
      notes: 'Mesa tranquila',
    };
    const booked = await http()
      .post('/v1/comida/reservations')
      .set(me.auth)
      .send({ restaurantId: id, ...booking })
      .expect(201);
    expect(booked.body).toMatchObject({ status: 'confirmada', time: '21:00', occasion: 'cita' });
    const moved = await http()
      .put(`/v1/comida/reservations/${booked.body.id}`)
      .set(me.auth)
      .send({ ...booking, time: '21:30' })
      .expect(200);
    expect(moved.body.time).toBe('21:30');
    // Una lista propia con el local dentro; sin sesión no se ve ni compartida.
    const made = await http()
      .post('/v1/comida/lists')
      .set(me.auth)
      .send({ name: 'Cenas' })
      .expect(200);
    const listId = made.body.lists[0].id;
    await http().put(`/v1/comida/lists/${listId}/restaurants/${id}`).set(me.auth).expect(204);
    const sharing = `/v1/comida/lists/${listId}/sharing`;
    await http().put(sharing).set(me.auth).send({ shared: true }).expect(204);
    const opened = await http().get(`/v1/comida/lists/${listId}`).set(me.auth).expect(200);
    expect(opened.body).toMatchObject({ name: 'Cenas', mine: true, shared: true });
    expect(opened.body.restaurants).toHaveLength(1);
    await http().get(`/v1/comida/lists/${listId}`).expect(401);
    await http().post('/v1/comida/lists').set(me.auth).send({ name: 'x' }).expect(400);
    // Con sitio no hay lista de espera; sin sesión, tampoco.
    const wait = { restaurantId: id, date, time: '20:00', partySize: 2 };
    await http().post('/v1/comida/waitlist').set(me.auth).send(wait).expect(409);
    await http().post('/v1/comida/waitlist').send(wait).expect(401);
    const waiting = await http().get('/v1/comida/waitlist').set(me.auth).expect(200);
    expect(waiting.body).toEqual({ entries: [] });
    const cancelled = await http()
      .post(`/v1/comida/reservations/${booked.body.id}/cancellation`)
      .set(me.auth)
      .expect(200);
    expect(cancelled.body.status).toBe('cancelada');
    const mine = await http().get('/v1/comida/reservations').set(me.auth).expect(200);
    expect(mine.body.reservations).toHaveLength(1);

    // Sin haber comido allí no hay reseña, y un pedido que aún no ha llegado no se reclama.
    const review = { stars: 5, text: 'Muy bien' };
    const refused = await http().put(`${base}/review`).set(me.auth).send(review).expect(403);
    expect(refused.body.error.code).toBe('FORBIDDEN');
    const reviews = await http().get(`${base}/reviews`).set(me.auth).expect(200);
    expect(reviews.body).toEqual({ rating: null, reviews: [], canReview: false });
    const order = await http().post('/v1/comida/orders').set(me.auth).send(body).expect(201);
    expect(order.body).toMatchObject({ issue: null, canReport: false });
    await http()
      .post(`/v1/comida/orders/${order.body.id}/issue`)
      .set(me.auth)
      .send({ reason: 'no-llego', items: [], text: '' })
      .expect(409);
    // Contestar a una incidencia es cosa del restaurante del pedido, no de quien pidió (SEG-28).
    await http()
      .post(`/v1/comida/owner/orders/${order.body.id}/claim`)
      .set(me.auth)
      .send({ refund: true })
      .expect(404);
  });

  test('un restaurante propio: alta solo con identidad verificada, carta, panel y respuesta a reseñas', async () => {
    const owner = await marta();
    const other = await user('laiagiro');
    const base = '/v1/comida/owner';
    const house = {
      name: 'Casa Marta',
      cuisine: 'catalana',
      priceLevel: 2,
      description: '',
      address: 'Carrer de Baix 3',
      prepMinutes: 20,
      delivery: false,
      pickup: true,
      deliveryFeeCents: 0,
      opensAt: '00:00',
      closesAt: '00:00',
      seats: 10,
      business: FOOD_BUSINESS,
    };
    await http().post(`${base}/restaurants`).set(other.auth).send(house).expect(403);
    await http()
      .post(`${base}/restaurants`)
      .set(owner.auth)
      .send({ ...house, pickup: false })
      .expect(400);
    const opened = await http().post(`${base}/restaurants`).set(owner.auth).send(house).expect(201);
    const id = opened.body.id;
    const dish = { section: 'Platos', name: 'Fricandó', description: '', priceCents: 1200 };
    await http().post(`${base}/restaurants/${id}/dishes`).set(owner.auth).send(dish).expect(400);
    const stew = await http()
      .post(`${base}/restaurants/${id}/dishes`)
      .set(owner.auth)
      .send({ ...dish, allergens: ['gluten'], traces: [], diets: [] })
      .expect(201);
    await http().get(`${base}/restaurants/${id}`).set(other.auth).expect(404);
    await http()
      .put(`${base}/dishes/${stew.body.id}/availability`)
      .set(other.auth)
      .send({ available: false })
      .expect(404);
    // Corregir el plato es cosa del dueño: otra persona recibe 404 y la carta no cambia.
    const fixed = {
      ...dish,
      priceCents: 1350,
      allergens: ['gluten', 'sulfitos'],
      traces: [],
      diets: [],
    };
    await http().put(`${base}/dishes/${stew.body.id}`).set(other.auth).send(fixed).expect(404);
    await http().put(`${base}/dishes/${stew.body.id}`).set(owner.auth).send(fixed).expect(204);
    const mine = await http().get(`${base}/restaurants`).set(owner.auth).expect(200);
    expect(mine.body.restaurants).toMatchObject([{ id, name: 'Casa Marta' }]);
    const panel = await http().get(`${base}/restaurants/${id}`).set(owner.auth).expect(200);
    expect(panel.body).toMatchObject({
      ordersToday: 0,
      dishes: [{ name: 'Fricandó', priceCents: 1350, allergens: ['gluten', 'sulfitos'] }],
    });
    const seen = await http().get(`/v1/comida/restaurants/${id}`).set(other.auth).expect(200);
    expect(seen.body.sections[0].dishes[0]).toMatchObject({ allergens: ['gluten', 'sulfitos'] });
    // La ficha se corrige entera y la pausa se ve al momento; otra persona no toca nada.
    const venue = `${base}/restaurants/${id}/venue`;
    await http().get(venue).set(other.auth).expect(404);
    const sheet = await http()
      .get(venue)
      .set({ ...owner.auth, [APP_CONTRACT_HEADER]: String(APP_CONTRACT) })
      .expect(200);
    expect(sheet.body).toEqual(house);
    await http().put(venue).set(other.auth).send(house).expect(404);
    await http()
      .put(venue)
      .set(owner.auth)
      .send({ ...house, address: 'Carrer Nou 8' })
      .expect(204);
    const pause = `${base}/restaurants/${id}/pause`;
    await http().put(pause).set(other.auth).send({ paused: true }).expect(404);
    await http().put(pause).set(owner.auth).send({ paused: true }).expect(204);
    const paused = await http().get(`/v1/comida/restaurants/${id}`).set(other.auth).expect(200);
    expect(paused.body).toMatchObject({ address: 'Carrer Nou 8', open: false });
    await http().put(pause).set(owner.auth).send({ paused: false }).expect(204);
    const money = await http().get(`${base}/restaurants/${id}/settlements`).set(owner.auth);
    expect(money.body).toEqual({ pending: { orders: 0, netCents: 0 }, settlements: [] });
    await http().post(`${base}/restaurants/${id}/settlements`).set(owner.auth).expect(409);
    await http().get(`${base}/restaurants/${id}/settlements`).set(other.auth).expect(404);
    await http()
      .put(`${base}/reviews/${id}/reply`)
      .set(owner.auth)
      .send({ text: 'Gracias' })
      .expect(404);
    // El restaurante anula una mesa: quien reservó lo ve en su reserva. Cerrarlo lo quita de la vista.
    const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const table = { date, time: '21:00', partySize: 2, occasion: 'cita', notes: '' };
    const booked = await http()
      .post('/v1/comida/reservations')
      .set(other.auth)
      .send({ restaurantId: id, ...table })
      .expect(201);
    const same = `/v1/comida/restaurants/${id}/availability?date=${date}&party=2`;
    const reservation = `&reservation=${booked.body.id}`;
    await http().get(`${same}${reservation}`).set(other.auth).expect(200);
    await http().get(`${same}${reservation}`).set(owner.auth).expect(404);
    const undo = `${base}/reservations/${booked.body.id}/cancellation`;
    await http().post(undo).set(other.auth).expect(404);
    await http().post(undo).set(owner.auth).expect(204);
    await http().post(undo).set(owner.auth).expect(409);
    const mineNow = await http()
      .get('/v1/comida/reservations')
      .set({ ...other.auth, [APP_CONTRACT_HEADER]: '1' })
      .expect(200);
    expect(mineNow.body.reservations).toMatchObject([{ status: 'cancelada', byVenue: true }]);
    await http().delete(`${base}/dishes/${stew.body.id}`).set(other.auth).expect(404);
    await http().delete(`${base}/dishes/${stew.body.id}`).set(owner.auth).expect(204);
    await http().delete(`${base}/restaurants/${id}`).set(other.auth).expect(404);
    await http().delete(`${base}/restaurants/${id}`).set(owner.auth).expect(204);
    await http().get(`/v1/comida/restaurants/${id}`).set(other.auth).expect(404);
  });

  test('una reseña y una lista compartida se denuncian, y cada caso va a la cuenta de su autora (R4A-04)', async () => {
    const me = await marta(true);
    const other = await user('laiagiro');
    const body = await pizzas(me.auth);
    const place = `/v1/comida/restaurants/${body.restaurantId}`;
    await http().post('/v1/comida/orders').set(me.auth).send(body).expect(201);
    comidaClock().offsetMs += 3 * 3_600_000;
    // La revisión automática abre caso sin que nadie denuncie.
    const text = 'Se donde vives, cocinero.';
    const saved = await http().put(`${place}/review`).set(me.auth).send({ stars: 1, text });
    expect(saved.status).toBe(200);
    const [review] = saved.body.reviews;
    const reason = { reason: 'harassment' };
    const report = (path: string, auth = other.auth) =>
      http().post(`/v1/comida/${path}/report`).set(auth).send(reason);
    await report(`reviews/${review.id}`).expect(204);
    // Sin respuesta no hay nada que denunciar, y lo propio no se denuncia.
    await report(`reviews/${review.id}/reply`).expect(404);
    await report(`reviews/${review.id}`, me.auth).expect(404);

    const made = await http().post('/v1/comida/lists').set(me.auth).send({ name: 'Cenas' });
    const listId = made.body.lists[0].id;
    await report(`lists/${listId}`).expect(404);
    await http()
      .put(`/v1/comida/lists/${listId}/sharing`)
      .set(me.auth)
      .send({ shared: true })
      .expect(204);
    await report(`lists/${listId}`).expect(204);
    await report(`lists/${KEY(9)}`).expect(404);

    const { cases } = (
      await http()
        .get('/v1/admin/moderation/cases')
        .set(await staffAuth('moderacion'))
        .expect(200)
    ).body;
    expect(cases).toHaveLength(2);
    expect(cases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'resena', accountId: me.accountId }),
        expect.objectContaining({ target: 'lista', accountId: me.accountId }),
      ]),
    );
  });

  test('en pausa, lo pagado se sigue viendo, cancelando y reclamando; no se pide nada (R4B-01)', async () => {
    const me = await marta();
    const body = await pizzas(me.auth);
    const order = await http().post('/v1/comida/orders').set(me.auth).send(body).expect(201);
    service<FlagService>(FlagService as never).pause(['comida']);
    const path = `/v1/comida/orders/${order.body.id}`;
    const again = { ...body, idempotencyKey: KEY(3) };
    await http().post('/v1/comida/orders').set(me.auth).send(again).expect(404);
    await http().get('/v1/comida/restaurants').set(me.auth).expect(404);
    await http().get('/v1/comida/orders').set(me.auth).expect(200);
    await http().get(path).set(me.auth).expect(200);
    await http().get('/v1/comida/reservations').set(me.auth).expect(200);
    await http().get('/v1/comida/owner/restaurants').set(me.auth).expect(200);
    // Aún no se ha entregado: la ruta contesta, y dice que no toca.
    const issue = { reason: 'no-llego', items: [], text: '' };
    await http().post(`${path}/issue`).set(me.auth).send(issue).expect(409);
    // Quien se quedó sin respuesta al pagar puede saber si se hizo (R8A-02).
    const paid = await http().get(`/v1/comida/purchases/${body.idempotencyKey}`).set(me.auth);
    expect(paid.body).toEqual({ orderIds: [order.body.id] });
    await http().post(`${path}/cancellation`).set(me.auth).expect(200);
  });

  test('con Banco en pausa el restaurante tampoco cobra sus ventas (R8A-01)', async () => {
    const me = await marta();
    service<FlagService>(FlagService as never).pause(['banco']);
    const path = `/v1/comida/owner/restaurants/${KEY(4)}/settlements`;
    const off = await http().post(path).set(me.auth).expect(404);
    expect(off.body.error.code).toBe('PILLAR_DISABLED');
    expect((await http().get(path).set(me.auth).expect(404)).body.error.code).toBe('NOT_FOUND');
  });

  test('con el pilar apagado sus rutas no existen', async () => {
    await start('social,tienda', { comida: true });
    const me = await user('martasoler');
    const off = await http().get('/v1/comida/restaurants').set(me.auth).expect(404);
    expect(off.body.error.code).toBe('PILLAR_DISABLED');
  });

  test('la portada cruza a quién sigo con lo que recomiendan, y el descuento solo lo pone el dueño', async () => {
    await start('', { comida: true, social: true });
    const [me, laia, pol] = [
      await user('martasoler'),
      await user('laiagiro'),
      await user('polvidal'),
    ];
    const list = await http().get('/v1/comida/restaurants?q=forno').set(me.auth).expect(200);
    const { id } = list.body.restaurants[0];
    for (const person of [laia, pol]) {
      await http().put(`/v1/comida/restaurants/${id}/recommendation`).set(person.auth).expect(204);
    }
    // Sin seguir a nadie no se ve la recomendación de nadie.
    const before = await http().get('/v1/comida/home').set(me.auth).expect(200);
    expect(before.body).toMatchObject({ again: [], friends: [] });
    expect(before.body.deals).toMatchObject([{ name: 'Can Segre', bookingDiscountPercent: 15 }]);

    await http().post(`/v1/social/follows/${laia.accountId}`).set(me.auth).expect(201);
    const home = await http().get('/v1/comida/home').set(me.auth).expect(200);
    expect(home.body.friends).toMatchObject([
      { restaurant: { id, recommended: false }, people: [{ username: 'laiagiro' }], others: 0 },
    ]);
    const social = (enabled: boolean) =>
      http().put('/v1/modes/social').set(laia.auth).send({ enabled }).expect(200);
    await social(false);
    // Con Social apagado no se la nombra aquí tampoco.
    expect((await http().get('/v1/comida/home').set(me.auth)).body.friends).toEqual([]);
    await social(true);
    await http().delete(`/v1/comida/restaurants/${id}/recommendation`).set(laia.auth).expect(204);
    const after = await http().get('/v1/comida/home').set(me.auth).expect(200);
    expect(after.body.friends).toEqual([]);

    await http()
      .put(`/v1/comida/owner/restaurants/${id}/discount`)
      .set(me.auth)
      .send({ percent: 30 })
      .expect(404);
    await http()
      .put(`/v1/comida/owner/restaurants/${id}/discount`)
      .set(me.auth)
      .send({ percent: 80 })
      .expect(400);
    await http().get('/v1/comida/home').expect(401);
  });

  test('pedido de grupo: quien tiene el enlace se suma, cada cual paga lo suyo y solo cierra quien abrió', async () => {
    const me = await marta();
    const laia = await user('laiagiro');
    const mine = await pizzas(me.auth);
    const opened = await http()
      .post('/v1/comida/groups')
      .set(me.auth)
      .send({ restaurantId: mine.restaurantId, mode: 'domicilio', address: '' })
      .expect(400);
    expect(opened.body.error.code).toBe('VALIDATION_FAILED');
    const group = await http()
      .post('/v1/comida/groups')
      .set(me.auth)
      .send({ restaurantId: mine.restaurantId, mode: 'domicilio', address: mine.address })
      .expect(201);
    expect(group.body).toMatchObject({ open: true, host: true, parts: [] });
    await http()
      .post('/v1/comida/orders')
      .set(me.auth)
      .send({ ...mine, groupId: group.body.id })
      .expect(201);
    const seen = await http().get(`/v1/comida/groups/${group.body.id}`).set(laia.auth).expect(200);
    expect(seen.body).toMatchObject({
      host: false,
      parts: [{ person: { username: 'martasoler' }, mine: false, itemCount: 2, totalCents: 1780 }],
    });
    await http().post(`/v1/comida/groups/${group.body.id}/close`).set(laia.auth).expect(404);
    await http().post(`/v1/comida/groups/${group.body.id}/close`).set(me.auth).expect(204);
    await http().get(`/v1/comida/groups/${group.body.id}`).expect(401);
  });
});
