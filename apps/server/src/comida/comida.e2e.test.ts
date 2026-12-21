import { citasAppHarness } from '../testing/citas-app';

const KEY = (n: number) => `01900000-0000-7000-8000-0000000004${String(n).padStart(2, '0')}`;
const OPENING = { address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true };

describe('rutas de Comida (COM-02, COM-10, COM-12, COM-23, COM-24, COM-38)', () => {
  const { start, http, user, verify } = citasAppHarness();

  /** Marta con cuenta de Banco y 50 € de saldo. */
  const marta = async () => {
    await start('', { comida: true });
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

  test('con el pilar apagado sus rutas no existen', async () => {
    await start('social,citas', { comida: true });
    const me = await user('martasoler');
    const off = await http().get('/v1/comida/restaurants').set(me.auth).expect(404);
    expect(off.body.error.code).toBe('PILLAR_DISABLED');
  });
});
