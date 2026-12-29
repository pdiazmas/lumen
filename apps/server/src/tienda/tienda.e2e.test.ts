import { FlagService } from '@lumen/flags';
import {
  APP_CONTRACT,
  APP_CONTRACT_HEADER,
  CLAIM_AFTER_DAYS,
  shopOrderNumber,
  ShopOrderPageSchema,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { syntheticVideo } from '@lumen/social/testing';
import sharp from 'sharp';
import { citasAppHarness } from '../testing/citas-app';
import { SHOP_BUSINESS } from '../testing/negocio';

const SHOP = {
  name: 'Barro y Sal',
  description: 'Cerámica',
  returnAddress: 'Carrer Major 1, 25001 Lleida',
  shippingCents: 400,
  dispatchDays: 2,
  business: SHOP_BUSINESS,
};
const OPENING = { address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true };

/** Lo que lee de un pedido la primera app que se repartió. */
const FIRST_APP_ORDER = [
  'address',
  'createdAt',
  'id',
  'items',
  'recipient',
  'refundedCents',
  'returnUntil',
  'shipBy',
  'shippingCents',
  'shopId',
  'shopName',
  'status',
  'subtotalCents',
  'totalCents',
  'tracking',
];

describe('rutas de la Tienda (TIE)', () => {
  const { start, http, user, verify, staffAuth, tiendaClock, cards, sent, service } =
    citasAppHarness();
  type Person = Awaited<ReturnType<typeof user>>;

  /** La app de hoy manda su contrato; la primera que se repartió, no. */
  const today = { [APP_CONTRACT_HEADER]: String(APP_CONTRACT) };
  const post = (who: Person, path: string, body: object = {}) =>
    http().post(path).set(who.auth).set(today).send(body);
  const put = (who: Person, path: string, body: object = {}) =>
    http().put(path).set(who.auth).set(today).send(body);
  const get = async (who: Person, path: string) =>
    (await http().get(path).set(who.auth).set(today).expect(200)).body;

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

  const picture = sharp({ create: { width: 60, height: 60, channels: 3, background: '#b96' } })
    .png()
    .toBuffer();
  const upload = async (person: Person, path: string, status = 200) =>
    http()
      .put(path)
      .set(person.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(await picture)
      .expect(status);

  /** Un producto a la venta, tal como lo ve quien compra. */
  const publish = async (laia: Person) => {
    const photo = await upload(laia, '/v1/tienda/seller/media/photo');
    await post(laia, '/v1/tienda/seller/products', {
      name: 'Taza',
      description: 'Hecha a mano',
      category: 'hogar',
      priceCents: 2_000,
      photoIds: [photo.body.id],
      variants: [{ name: '', stock: 3 }],
    }).expect(204);
    const [{ id }] = (await get(laia, '/v1/tienda/products')).products;
    return get(laia, `/v1/tienda/products/${id}`);
  };
  /** Laia con su tienda abierta y una taza a la venta. */
  const seller = async (extras = {}) => {
    await start('', { tienda: true, social: true, ...extras });
    const laia = await user('laiagiro');
    await put(laia, '/v1/tienda/seller/shop', SHOP).expect(403);
    expect((await get(laia, '/v1/tienda/seller')).needs).toBe('identidad');
    await withBank(laia);
    await put(laia, '/v1/tienda/seller/shop', { ...SHOP, comision: 0 }).expect(400);
    // Sin decir quién vende no se abre, y el NIF tiene que estar bien (NUC-06).
    for (const business of [undefined, { ...SHOP_BUSINESS, taxId: '12345678A' }])
      await put(laia, '/v1/tienda/seller/shop', { ...SHOP, business }).expect(400);
    const shop = (await put(laia, '/v1/tienda/seller/shop', SHOP).expect(200)).body;
    return { laia, shop, product: await publish(laia) };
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
    // Quien no ha comprado nada no tiene qué enseñar.
    await upload(marta, '/v1/tienda/media/photo', 403);
    const before = await balance(marta);
    const [variant] = product.variants;
    await http().get(`/v1/tienda/media/${product.photoId}`).expect(401);
    const photo = (query = '') =>
      http().get(`/v1/tienda/media/${product.photoId}${query}`).set(marta.auth).expect(200);
    await photo();
    await photo('?v=pequena');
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

    // A la primera app no le llegan los campos que no conoce: rechazaría la respuesta entera.
    expect(ShopOrderPageSchema.safeParse(await get(marta, '/v1/tienda/orders')).success).toBe(true);
    const old = (await http().get('/v1/tienda/orders').set(marta.auth).expect(200)).body;
    expect(Object.keys(old)).toEqual(['orders']);
    expect(Object.keys(old.orders[0]).sort()).toEqual(FIRST_APP_ORDER);

    const panel = await get(laia, '/v1/tienda/seller');
    expect(panel).toMatchObject({ pending: 1, orders: [{ id, netCents: 2_200 }] });
    expect((await get(laia, '/v1/notices?tolerant=1')).notices).toMatchObject([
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
    await http().delete(`/v1/tienda/orders/${id}/return`).set(marta.auth).expect(200);
    await post(marta, `/v1/tienda/orders/${id}/return`, { text: 'No me sirve' }).expect(200);
    await post(marta, `/v1/tienda/orders/${id}/return/shipment`, { tracking: 'V1' }).expect(200);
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
    for (const event of ['visto', 'abierto'])
      await post(marta, `/v1/social/ads/${ad.id}/events`, { event }).expect(204);
    // El móvil ya no dice de qué anuncio viene: lo sabe el servidor.
    await post(marta, '/v1/tienda/purchases', purchase(variant.id)).expect(201);
    // En el panel va primero lo que vence antes.
    expect(await commissions()).toEqual([0, 100]);
    expect((await get(laia, ads)).ads).toMatchObject([
      { state: 'activo', sales: 1, salesCents: 2_000, commissionCents: 100 },
    ]);
    // Con ventas no puede pasar a ser otro: ni el anuncio ni las opiniones serían de lo mismo.
    const edited = {
      ...{ name: 'Taza', description: '', category: 'moda', priceCents: 2_000 },
      ...{ photoIds: product.photoIds, variants: [{ id: variant.id, name: '', stock: 3 }] },
    };
    await put(laia, `/v1/tienda/seller/products/${product.id}`, edited).expect(409);
    expect((await get(laia, ads)).ads).toMatchObject([{ state: 'activo' }]);
  });

  test('lo que se bloquea no se compra, y un desacuerdo lo decide soporte', async () => {
    const { laia, shop, product } = await seller({ moderation: true, support: true });
    const marta = await withBank(await user('martasoler'));
    const before = await balance(marta);
    const [variant] = product.variants;
    const paid = await post(marta, '/v1/tienda/purchases', purchase(variant.id)).expect(201);
    const [{ id }] = paid.body.orders;
    await post(laia, `/v1/tienda/seller/orders/${id}/shipment`, { tracking: 'ES1' }).expect(204);
    // Recién enviado aún está de camino: no se puede decir que no ha llegado.
    await post(marta, `/v1/tienda/orders/${id}/claim`, { text: 'No ha llegado' }).expect(409);
    tiendaClock().offsetMs += CLAIM_AFTER_DAYS * 86_400_000;
    const shot = (await upload(marta, '/v1/tienda/media/photo')).body.id;
    const claim = { text: 'No ha llegado', photoIds: [shot] };
    await post(marta, `/v1/tienda/orders/${id}/claim`, claim).expect(200);
    expect(await get(marta, `/v1/tienda/shops/${shop.id}/business`)).toEqual({
      business: SHOP_BUSINESS,
    });
    expect((await get(laia, '/v1/notices?tolerant=1')).notices).toMatchObject([
      { kind: 'tienda.claim' },
    ]);
    const dispute = `/v1/tienda/seller/orders/${id}/dispute`;
    await post(laia, dispute, { text: '' }).expect(400);
    await post(laia, dispute, { text: 'Consta entregado' }).expect(204);

    const staff = await staffAuth('soporte');
    const disputes = '/v1/admin/support/shop-disputes';
    const open = await http().get(disputes).set(staff).expect(200);
    expect(open.body).toMatchObject([
      { orderId: id, shopText: 'Consta entregado', buyerPhotoIds: [shot] },
    ]);
    // El equipo ve las fotos de la reclamación, y solo esas.
    const shown = `/v1/admin/support/shop-orders/${id}/photos`;
    await http().get(`${shown}/${shot}`).set(staff).expect('Content-Type', 'image/jpeg');
    await http().get(`${shown}/${product.photoId}`).set(staff).expect(404);
    const decide = (body: object) => http().post(`${disputes}/${id}`).set(staff).send(body);
    // Las dos partes tienen que poder leer por qué, también cuando se devuelve.
    await decide({ refund: true }).expect(400);
    const decision = { refund: true, answer: 'El seguimiento acaba en otra ciudad.' };
    await decide(decision).expect(204);
    await decide(decision).expect(404);
    expect(await balance(marta)).toBe(before);
    const [sale] = (await get(laia, '/v1/tienda/seller')).orders;
    expect(sale).toMatchObject({ status: 'devuelto', decisionText: decision.answer });
    const found = await http()
      .get(`/v1/admin/support/shop-orders?n=${shopOrderNumber(id)}`)
      .set(staff)
      .expect(200);
    expect(found.body).toMatchObject([{ orderId: id, buyer: 'martasoler', status: 'devuelto' }]);
    // Con el dinero ya devuelto no hay nada que volver a abrir.
    await http().post(`${disputes}/${id}/reopen`).set(staff).expect(404);

    await post(marta, '/v1/blocks', { accountId: laia.accountId }).expect(204);
    await http().get(`/v1/tienda/products/${product.id}`).set(marta.auth).expect(404);
    await http().get(`/v1/tienda/shops/${shop.id}`).set(marta.auth).expect(404);
    // De vacaciones no vende a nadie, y la dirección de vuelta se cambia aparte.
    const nil = await user('nilroca');
    await put(laia, '/v1/tienda/seller/pause', { paused: true }).expect(204);
    const seen = () => http().get(`/v1/tienda/products/${product.id}`).set(nil.auth).expect(200);
    expect((await seen()).body).toMatchObject({ soldOut: true });
    await put(laia, '/v1/tienda/seller/pause', { paused: false }).expect(204);
    expect((await seen()).body).toMatchObject({ soldOut: false });
    const returnAddress = 'Carrer Major 8, 25007 Lleida';
    await put(laia, '/v1/tienda/seller/return-address', { returnAddress }).expect(204);
    expect(await get(laia, '/v1/tienda/seller')).toMatchObject({ returnAddress });
    await post(marta, '/v1/tienda/purchases', purchase(variant.id)).expect(409);
  });

  test('una opinión y una tienda también se denuncian', async () => {
    const { laia, shop, product } = await seller({ moderation: true });
    const marta = await user('martasoler');
    const body = { reason: 'fraude', text: '' };
    await post(marta, `/v1/tienda/shops/${shop.id}/report`, body).expect(204);
    await post(laia, `/v1/tienda/shops/${shop.id}/report`, body).expect(404);
    await post(marta, `/v1/tienda/reviews/${uuidv7()}/report`, body).expect(404);
    const staff = await staffAuth('moderacion');
    const queue = await http().get('/v1/admin/moderation/cases').set(staff).expect(200);
    const found = queue.body.cases.find((item: { target: string }) => item.target === 'tienda');
    await http()
      .post(`/v1/admin/moderation/cases/${found.id}/decision`)
      .set(staff)
      .send({
        action: 'retirar',
        ground: 'condiciones',
        statement: 'La tienda vende falsificaciones y no puede seguir abierta.',
        seen: 0,
      })
      .expect((res) => expect(res.status).toBeLessThan(300));
    await http().get(`/v1/tienda/products/${product.id}`).set(marta.auth).expect(404);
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
    await post(marta, `/v1/tienda/reviews/${id}/report`, { reason: 'acoso', text: '' }).expect(404);
    await post(laia, `/v1/tienda/reviews/${id}/report`, { reason: 'acoso', text: '' }).expect(204);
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
        expect.objectContaining({ target: 'tienda', accountId: laia.accountId }),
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

  test('sin Banco se paga con tarjeta y quien vende da sus datos de cobro (D-297)', async () => {
    await start('social,tienda', { tienda: true });
    const laia = await user('laiagiro');
    const back = { path: '/tienda/vender', app: true };
    const setup = '/v1/tienda/seller/payout-setup';
    await post(laia, setup, { back }).expect(403);
    await verify(laia.auth);
    expect((await get(laia, '/v1/tienda/seller')).needs).toBe('cuenta');
    await post(laia, setup, { back: { path: '//otro.example', app: true } }).expect(400);
    // Sin correo no se le puede abrir la cuenta de cobro.
    await post(laia, setup, { back }).expect(404);
    const contact = { channel: 'email', destination: 'laia@lumen.example' };
    const started = await post(laia, '/v1/account/contacts', { contact }).expect(200);
    await post(laia, '/v1/account/contacts/verify', {
      challengeId: started.body.challengeId,
      code: sent().at(-1)!.vars.code,
    }).expect(204);
    await post(laia, setup, { back }).expect(200);
    expect((await get(laia, '/v1/tienda/seller')).needs).toBeNull();
    await put(laia, '/v1/tienda/seller/shop', SHOP).expect(200);
    const [variant] = (await publish(laia)).variants;

    const marta = await user('martasoler');
    const order = purchase(variant.id);
    const unpaid = await post(marta, '/v1/tienda/purchases', order).expect(402);
    expect(unpaid.body.error.code).toBe('CARD_DECLINED');
    const session = {
      amountCents: 2_400,
      idempotencyKey: order.idempotencyKey,
      back: { path: '/tienda/carrito', app: false },
    };
    cards().outcome = 'abierta';
    const page = await post(marta, '/v1/tienda/card-sessions', session).expect(200);
    expect(page.body.url).toContain('/tienda/carrito');
    await post(marta, '/v1/tienda/purchases', order).expect(402);
    cards().pay();
    const paid = await post(marta, '/v1/tienda/purchases', order).expect(201);
    await post(marta, `/v1/tienda/orders/${paid.body.orders[0].id}/cancellation`).expect(200);
    expect([...cards().refunds.values()]).toEqual([2_400]);
  });

  test('de la página del proveedor solo se vuelve a pantallas de LUMEN', async () => {
    await start('social,tienda', { tienda: true });
    const to = (path: string) =>
      http()
        .get(`/v1/tienda/provider-return?to=${encodeURIComponent(path)}`)
        .expect(302);
    expect((await to('/tienda/carrito')).headers.location).toBe('lumen://tienda/carrito');
    expect((await to('//otro.example')).headers.location).toBe('lumen://inicio');
  });

  test('con Banco en pausa no se compra, y sin él en la edición da igual (D-297)', async () => {
    const { laia, product } = await seller();
    service(FlagService).pause(['banco']);
    const res = await post(laia, '/v1/tienda/purchases', purchase(product.variants[0].id));
    expect(res.body.error.code).toBe('PILLAR_DISABLED');
    await get(laia, '/v1/tienda/orders');
  });

  test('con Banco no hay cobros con tarjeta', async () => {
    const { laia } = await seller();
    const back = { path: '/tienda/vender', app: true };
    await post(laia, '/v1/tienda/seller/payout-setup', { back }).expect(404);
  });
});
