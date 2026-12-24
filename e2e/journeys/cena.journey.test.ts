import { citasAppHarness, PIXEL } from '@lumen/server/testing';
import { bank } from './bank';

/**
 * Recorrido cruzado «cena de grupo» (puerta de la fase 7, CIT-27, TRV-06): una persona reserva mesa
 * para tres, paga el pedido con su Cartera y divide el gasto; cada amiga paga su parte
 * desde su cuenta y quien pagó ve quién ha cumplido. Al final lo cuenta en Social etiquetando el
 * restaurante (SOC-21).
 */
describe('recorrido cruzado: cena de grupo', () => {
  const harness = citasAppHarness();
  const { start, http } = harness;

  test('reservar, pagar y repartir la cuenta entre tres', async () => {
    await start('', { comida: true, social: true });
    const { client, balance, nextKey, payLatestRequest } = bank(harness);
    const marta = await client('martasoler', 5_000);
    const laia = await client('laiagiro', 2_000);
    const jordi = await client('jordipuig', 2_000);

    const found = await http().get('/v1/comida/restaurants?q=forno').set(marta.auth).expect(200);
    const restaurantId = found.body.restaurants[0].id;
    const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await http()
      .post('/v1/comida/reservations')
      .set(marta.auth)
      .send({ restaurantId, date, time: '21:00', partySize: 3, occasion: 'cumpleanos', notes: '' })
      .expect(201);

    const place = await http()
      .get(`/v1/comida/restaurants/${restaurantId}`)
      .set(marta.auth)
      .expect(200);
    const order = await http()
      .post('/v1/comida/orders')
      .set(marta.auth)
      .send({
        restaurantId,
        mode: 'domicilio',
        items: [{ dishId: place.body.sections[0].dishes[0].id, quantity: 3, note: '' }],
        address: 'Carrer Major 14, 2n 1a',
        instructions: '',
        contactless: false,
        expectedTotalCents: 2_670,
        idempotencyKey: nextKey(),
      })
      .expect(201);
    expect(order.body.totalCents).toBe(2_670);

    const split = await http()
      .post('/v1/banco/splits')
      .set(marta.auth)
      .send({
        totalCents: order.body.totalCents,
        concept: 'Cena de cumpleaños',
        people: [laia.accountId, jordi.accountId],
      })
      .expect(201);
    expect(split.body.shareCents).toBe(890);
    await payLatestRequest(laia.auth);
    const pending = await http().get('/v1/banco/splits').set(marta.auth).expect(200);
    expect(pending.body.splits[0].shares.map((s: { status: string }) => s.status).sort()).toEqual([
      'pagada',
      'pendiente',
    ]);
    await payLatestRequest(jordi.auth);

    expect(await balance(marta.auth)).toBe(5_000 - 2_670 + 2 * 890);
    expect(await balance(laia.auth)).toBe(1_110);
    const done = await http().get('/v1/banco/splits').set(marta.auth).expect(200);
    expect(done.body.splits[0].shares.every((s: { status: string }) => s.status === 'pagada')).toBe(
      true,
    );

    const media = await http()
      .put('/v1/social/media')
      .set(marta.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(PIXEL)
      .expect(200);
    const post = {
      mediaIds: [media.body.id],
      caption: 'Cumpleaños redondo',
      location: null,
      hideLikes: false,
      aiGenerated: false,
      music: null,
    };
    const tag = { kind: 'restaurante', id: restaurantId };
    // El nombre lo pone el servidor: quien publica no puede inventarlo ni etiquetar algo que no existe.
    await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({ ...post, lumenTag: { ...tag, label: 'Otro sitio' } })
      .expect(400);
    await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({ ...post, lumenTag: { ...tag, id: marta.accountId } })
      .expect(404);
    const published = await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({ ...post, lumenTag: tag })
      .expect(201);
    expect(published.body.lumenTag).toEqual({ ...tag, label: place.body.name });
  });
});
