import { uuidv7 } from '@lumen/crypto';
import { syntheticVideo } from '@lumen/social/testing';
import sharp from 'sharp';
import { citasAppHarness } from '../testing/citas-app';

const SHOP = { name: 'Barro y Sal', description: 'Cerámica', shippingCents: 400, dispatchDays: 2 };
const OPENING = { address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true };

describe('rutas de la Tienda (TIE)', () => {
  const { start, http, user, verify, staffAuth } = citasAppHarness();
  type Person = Awaited<ReturnType<typeof user>>;

  const post = (who: Person, path: string, body: object = {}) =>
    http().post(path).set(who.auth).send(body);
  const put = (who: Person, path: string, body: object = {}) =>
    http().put(path).set(who.auth).send(body);
  const get = async (who: Person, path: string) =>
    (await http().get(path).set(who.auth).expect(200)).body;

  const withBank = async (person: Person) => {
    await verify(person.auth);
    await post(person, '/v1/banco/account', OPENING).expect(201);
    await post(person, '/v1/banco/topups', {
      amountCents: 20_000,
      source: 'tarjeta',
      idempotencyKey: uuidv7(),
    }).expect(201);
    return person;
  };
  const balance = async (person: Person) =>
    (await get(person, '/v1/banco/account')).account.balanceCents;

  /** Laia con su tienda abierta y una taza a la venta. */
  const seller = async (extras = {}) => {
    await start('', { tienda: true, social: true, ...extras });
    const laia = await user('laiagiro');
    await put(laia, '/v1/tienda/seller/shop', SHOP).expect(403);
    await withBank(laia);
    await put(laia, '/v1/tienda/seller/shop', { ...SHOP, comision: 0 }).expect(400);
    const shop = (await put(laia, '/v1/tienda/seller/shop', SHOP).expect(200)).body;
    const photo = await http()
      .put('/v1/tienda/seller/media/photo')
      .set(laia.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(
        await sharp({ create: { width: 60, height: 60, channels: 3, background: '#b96' } })
          .png()
          .toBuffer(),
      )
      .expect(200);
    await post(laia, '/v1/tienda/seller/products', {
      name: 'Taza',
      description: 'Hecha a mano',
      category: 'hogar',
      priceCents: 2_000,
      photoIds: [photo.body.id],
      variants: [{ name: '', stock: 3 }],
    }).expect(204);
    const [{ id }] = (await get(laia, '/v1/tienda/products')).products;
    const product = await get(laia, `/v1/tienda/products/${id}`);
    return { laia, shop, product };
  };
  const purchase = (variantId: string, extra = {}) => ({
    lines: [{ variantId, quantity: 1, ...extra }],
    recipient: 'Marta Soler',
    address: 'Carrer Nou 4, 25001 Lleida',
    expectedTotalCents: 2_400,
    idempotencyKey: uuidv7(),
  });

  test('comprar, enviar, recibir y opinar', async () => {
    const { laia, product } = await seller();
    const marta = await withBank(await user('martasoler'));
    const before = await balance(marta);
    const [variant] = product.variants;
    await http().get(`/v1/tienda/media/${product.photoId}`).expect(401);
    await http().get(`/v1/tienda/media/${product.photoId}`).set(marta.auth).expect(200);
    const cart = await post(marta, '/v1/tienda/cart', { variantIds: [variant.id] }).expect(200);
    expect(cart.body.items).toMatchObject([{ priceCents: 2_000, stock: 3 }]);
    await post(laia, '/v1/tienda/purchases', purchase(variant.id)).expect(403);
    const order = purchase(variant.id);
    const placed = `/v1/tienda/purchases/${order.idempotencyKey}`;
    expect(await get(marta, placed)).toEqual({ orderIds: [] });
    const paid = await post(marta, '/v1/tienda/purchases', order).expect(201);
    const [{ id }] = paid.body.orders;
    expect(await get(marta, placed)).toEqual({ orderIds: [id] });
    expect(await get(laia, placed)).toEqual({ orderIds: [] });
    expect(await balance(marta)).toBe(before - 2_400);
    // Con un pedido sin enviar, la baja se niega antes de borrar nada.
    const leaving = await http().delete('/v1/account').set(marta.auth).send({ confirm: true });
    expect(leaving.body.error).toMatchObject({ code: 'ORDERS_OPEN' });

    const panel = await get(laia, '/v1/tienda/seller');
    expect(panel).toMatchObject({ pending: 1, orders: [{ id, netCents: 2_200 }] });
    expect((await get(laia, '/v1/notices')).notices).toMatchObject([
      { kind: 'tienda.order', ref: id },
    ]);
    await post(marta, `/v1/tienda/seller/orders/${id}/shipment`, { tracking: '' }).expect(404);
    await post(laia, `/v1/tienda/seller/orders/${id}/shipment`, { tracking: 'ES1' }).expect(204);
    await put(marta, `/v1/tienda/products/${product.id}/review`, { stars: 5, text: '' }).expect(
      403,
    );
    await post(marta, `/v1/tienda/orders/${id}/reception`).expect(200);
    await put(marta, `/v1/tienda/products/${product.id}/review`, { stars: 5, text: '' }).expect(
      200,
    );
    await post(marta, `/v1/tienda/orders/${id}/return`, { text: 'No me sirve' }).expect(200);
    await post(laia, `/v1/tienda/seller/orders/${id}/return`).expect(204);
    expect(await get(marta, `/v1/tienda/orders/${id}`)).toMatchObject({
      status: 'devuelto',
      refundedCents: 2_400,
    });
    expect(await balance(marta)).toBe(before);
    const [refund] = (await get(marta, '/v1/banco/movements')).movements;
    expect(await get(marta, `/v1/banco/movements/${refund.id}/origin`)).toMatchObject({
      place: { pillar: 'tienda', kind: 'pedido', id },
    });
  });

  test('una compra desde un anuncio de Reels lleva su comisión, y solo si se abrió', async () => {
    const { laia, shop, product } = await seller();
    const marta = await withBank(await user('martasoler'));
    const video = await http()
      .put('/v1/social/media/video?filtro=normal&inicio=0')
      .set(laia.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(await syntheticVideo(1))
      .expect(200);
    const reel = await post(laia, '/v1/social/posts', {
      mediaIds: [video.body.id],
      caption: 'Del horno #ceramica',
      location: null,
      hideLikes: false,
      aiGenerated: false,
      music: null,
    }).expect(201);
    const ads = `/v1/social/venues/${shop.id}/ads`;
    const body = { postId: reel.body.id, productId: product.id };
    await post(marta, ads, body).expect(404);
    await post(laia, ads, body).expect(204);
    const [ad] = (await get(marta, '/v1/social/reels/ads')).ads;
    expect(ad.product).toMatchObject({ kind: 'producto', name: 'Taza', venueName: SHOP.name });

    const [variant] = product.variants;
    const commissions = async () =>
      (await get(laia, '/v1/tienda/seller')).orders.map(
        (order: { adCommissionCents: number }) => order.adCommissionCents,
      );
    await post(marta, '/v1/tienda/purchases', purchase(variant.id, { adId: ad.id })).expect(201);
    expect(await commissions()).toEqual([0]);
    await post(marta, `/v1/social/ads/${ad.id}/events`, { event: 'abierto' }).expect(204);
    await post(marta, '/v1/tienda/purchases', purchase(variant.id, { adId: ad.id })).expect(201);
    expect(await commissions()).toEqual([100, 0]);
  });

  test('una opinión se denuncia, y un aviso con la dirección de la tienda lleva a quien la lleva (MED-07)', async () => {
    const { laia, shop, product } = await seller({ moderation: true });
    const marta = await withBank(await user('martasoler'));
    const [variant] = product.variants;
    const paid = await post(marta, '/v1/tienda/purchases', purchase(variant.id)).expect(201);
    const [{ id: order }] = paid.body.orders;
    await post(laia, `/v1/tienda/seller/orders/${order}/shipment`, { tracking: '' }).expect(204);
    await post(marta, `/v1/tienda/orders/${order}/reception`).expect(200);
    const review = { stars: 1, text: 'Quien vende esto da asco' };
    const written = await put(marta, `/v1/tienda/products/${product.id}/review`, review).expect(
      200,
    );
    const { id } = written.body.reviews[0];
    await post(marta, `/v1/tienda/reviews/${id}/report`, { reason: 'harassment' }).expect(404);
    await post(laia, `/v1/tienda/reviews/${id}/report`, { reason: 'harassment' }).expect(204);
    await http()
      .post('/v1/illegal-content')
      .send({
        url: `https://lumen.app/tienda/tiendas/${shop.id}`,
        explanation: 'Vende copias de mis piezas con mi firma.',
        childAbuse: false,
        name: 'Pere Vila',
        email: 'pere@example.com',
        language: 'es',
        goodFaith: true,
      })
      .expect(201);
    const staff = await staffAuth('moderacion');
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(staff).expect(200)).body;
    expect(cases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ...{ origin: 'tienda', target: 'resena', reason: 'acoso', accountId: marta.accountId },
        }),
        expect.objectContaining({ target: 'cuenta', accountId: laia.accountId }),
      ]),
    );
    // Cambiarla después no esconde lo que se denunció (REP9-04).
    const edited = { stars: 5, text: 'Todo estupendo' };
    await put(marta, `/v1/tienda/products/${product.id}/review`, edited).expect(200);
    const reported = cases.find((item: { target: string }) => item.target === 'resena');
    const seen = await http().get(`/v1/admin/moderation/cases/${reported.id}`).set(staff);
    expect(seen.body).toMatchObject({
      evidence: { text: edited.text },
      changedFrom: [review.text],
    });
  });

  test('un producto denunciado llega a moderación, que puede retirarlo', async () => {
    const { product } = await seller({ moderation: true });
    const marta = await user('martasoler');
    const report = `/v1/tienda/products/${product.id}/report`;
    await post(marta, report, { reason: 'fraude', text: 'Es una copia' }).expect(204);
    const staff = await staffAuth('moderacion');
    const queue = await http().get('/v1/admin/moderation/cases').set(staff).expect(200);
    const found = queue.body.cases.find((item: { origin: string }) => item.origin === 'tienda');
    expect(found).toMatchObject({ target: 'producto' });
    await http()
      .post(`/v1/admin/moderation/cases/${found.id}/decision`)
      .set(staff)
      .send({
        action: 'retirar',
        ground: 'condiciones',
        statement: 'El producto es una falsificación y no se puede vender aquí.',
        seen: 0,
      })
      .expect((res) => expect(res.status).toBeLessThan(300));
    await http().get(`/v1/tienda/products/${product.id}`).set(marta.auth).expect(404);
  });
});
