import { citasAppHarness } from '@lumen/server/testing';
import { bank } from './bank';

/**
 * Recorrido de Comida (puerta de la fase 7): buscar un restaurante, guardarlo, pedir pagando con la
 * Cartera, seguir el pedido, cancelarlo a tiempo con su reembolso y reservar una mesa.
 */
describe('recorrido de Comida', () => {
  const harness = citasAppHarness();
  const { start, http } = harness;

  test('del buscador al pedido pagado, el reembolso y la reserva', async () => {
    await start('', { comida: true });
    const { client, balance, nextKey } = bank(harness);
    const marta = await client('martasoler', 5_000);

    const found = await http().get('/v1/comida/restaurants?q=forno').set(marta.auth).expect(200);
    const restaurantId = found.body.restaurants[0].id;
    const base = `/v1/comida/restaurants/${restaurantId}`;
    await http().put(`${base}/favorite`).set(marta.auth).expect(204);
    const place = await http().get(base).set(marta.auth).expect(200);
    expect(place.body.favorite).toBe(true);
    const dish = place.body.sections[0].dishes[0];

    const order = await http()
      .post('/v1/comida/orders')
      .set(marta.auth)
      .send({
        restaurantId,
        mode: 'domicilio',
        items: [{ dishId: dish.id, quantity: 2, note: '' }],
        address: 'Carrer Major 14, 2n 1a',
        instructions: '',
        contactless: false,
        expectedTotalCents: 1_780,
        idempotencyKey: nextKey(),
      })
      .expect(201);
    expect(await balance(marta.auth)).toBe(3_220);
    const tracking = await http().get(`/v1/comida/orders/${order.body.id}`).set(marta.auth);
    expect(tracking.body.status).toBe('recibido');

    await http()
      .post(`/v1/comida/orders/${order.body.id}/cancellation`)
      .set(marta.auth)
      .expect(200);
    expect(await balance(marta.auth)).toBe(5_000);

    const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const booked = await http()
      .post('/v1/comida/reservations')
      .set(marta.auth)
      .send({ restaurantId, date, time: '21:00', partySize: 2, occasion: 'ninguna', notes: '' })
      .expect(201);
    expect(booked.body.status).toBe('confirmada');
    const mine = await http().get('/v1/comida/reservations').set(marta.auth).expect(200);
    expect(mine.body.reservations).toHaveLength(1);
    const home = await http().get('/v1/home').set(marta.auth).expect(200);
    expect(home.status).toBe(200);
  });
});
