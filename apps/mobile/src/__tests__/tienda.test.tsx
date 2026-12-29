import { openAuthSessionAsync } from 'expo-web-browser';
import { Platform } from 'react-native';
import type { CartItem, OwnProduct, SellerPanel, ShopOrder } from '@lumen/contracts';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  addToCart,
  priceShopCart,
  resetShopCart,
  setShipping,
  useShopCart,
} from '@/pillars/tienda/cartStore';
import { compileWith } from '@/testing/pillars';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { PRODUCT, PRODUCT_CARD, SELLER_ORDER, SHOP, SHOP_ORDER } from '@/testing/tiendaFixtures';
import { useSession } from '@/state/session';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(async () => ({})) }));
const openPage = jest.mocked(openAuthSessionAsync);
const CARD_PAGE = 'https://checkout.stripe.com/c/pay/1';

const [BLUE, WHITE] = PRODUCT.variants;
const PRODUCT_PATH = `/v1/tienda/products/${PRODUCT.id}`;
const ORDER_PATH = `/v1/tienda/orders/${SHOP_ORDER.id}`;
const item = (change: Partial<CartItem> = {}): CartItem => ({
  variantId: BLUE!.id,
  variantName: 'Azul',
  stock: 3,
  productId: PRODUCT.id,
  productName: PRODUCT.name,
  photoId: PRODUCT.photoId,
  priceCents: 1800,
  shop: SHOP,
  ...change,
});
const AD_ID = '01900000-0000-7000-8000-000000000ad1';

beforeEach(() => {
  signedIn();
  resetShopCart();
});

describe('carrito (los precios los pone el servidor)', () => {
  test('agrupa por tienda, cobra un envío por cada una y no pasa de lo que queda', () => {
    const other = { ...SHOP, id: AD_ID, name: 'Otra', shippingCents: 0 };
    const priced = priceShopCart(
      [
        { variantId: BLUE!.id, quantity: 5, seenCents: 2000 },
        { variantId: WHITE!.id, quantity: 1, seenCents: 1800 },
        { variantId: AD_ID, quantity: 2, seenCents: 500 },
      ],
      [item(), item({ variantId: AD_ID, priceCents: 500, shop: other })],
    );
    expect(priced).toMatchObject({
      reduced: true,
      gone: [WHITE!.id],
      subtotalCents: 3 * 1800 + 2 * 500,
      shippingCents: 350,
      totalCents: 6750,
    });
    expect(priced.groups.map((group) => group.shop.name)).toEqual(['Taller Nou', 'Otra']);
    // Se avisa del precio que ha cambiado desde que se añadió, y solo de ese.
    expect(priced.groups.map((group) => group.lines[0]!.wasCents)).toEqual([2000, null]);
  });

  test('lo de una tienda de vacaciones va aparte, sin cobrarlo ni perderlo', () => {
    const resting = item({ shop: { ...SHOP, paused: true } });
    const priced = priceShopCart(
      [{ variantId: BLUE!.id, quantity: 1, seenCents: 1800 }],
      [resting],
    );
    expect(priced).toMatchObject({ soldOut: [resting], gone: [], lines: [], totalCents: 0 });
  });

  test('no pasa de lo que queda y todo se borra al cerrar sesión', async () => {
    for (let i = 0; i < 5; i++) addToCart(BLUE!, 1800);
    expect(useShopCart.getState().lines).toEqual([
      { variantId: BLUE!.id, quantity: 3, seenCents: 1800 },
    ]);
    setShipping({ city: 'Lleida' });
    await useSession.getState().signOut();
    expect(useShopCart.getState()).toMatchObject({ lines: [], shipping: { city: '' } });
  });
});

describe('comprar (TIE-01 a TIE-05)', () => {
  const pay = async () => {
    await renderRouter(routes(), { initialUrl: '/tienda/carrito' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Pagar 21,50 €' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar y pagar' }));
  };

  test('la portada enseña productos y filtra por categoría y guardados', async () => {
    const list = { products: [PRODUCT_CARD], nextPage: null };
    const calls = mockServer({
      '/v1/tienda/products': [list, list, list, { products: [], nextPage: null }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda' });
    expect(await screen.findByRole('button', { name: /Taza de gres/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hogar' }));
    await waitFor(() => expect(calls.at(-1)?.query).toContain('category=hogar'));
    await fireEvent.press(screen.getByRole('button', { name: 'Todo' }));
    await waitFor(() => expect(calls.at(-1)?.query).not.toContain('category'));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardados' }));
    expect(await screen.findByText('Aún no has guardado nada')).toBeTruthy();
    expect(calls.at(-1)?.query).toContain('saved=1');
  });

  test('en la ficha se elige la opción, solo entre las que quedan, y se compra', async () => {
    mockServer({
      [PRODUCT_PATH]: [PRODUCT],
      [`${PRODUCT_PATH}/reviews`]: [{ reviews: [], canReview: false }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    expect(await screen.findByRole('button', { name: 'Blanca · Agotado' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Azul' }));
    expect(await screen.findByText('Quedan 3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Al carrito' }));
    expect(await screen.findByText('Añadido al carrito')).toBeTruthy();
    expect(useShopCart.getState().lines).toEqual([
      { variantId: BLUE!.id, quantity: 1, seenCents: 1800 },
    ]);
    await fireEvent.press(screen.getByRole('button', { name: 'Comprar' }));
    expect(screen).toHavePathname('/tienda/comprar');
  });

  test('se paga lo que se ve, con la dirección del último pedido, y se abre el pedido', async () => {
    addToCart(BLUE!, 1800);
    const calls = mockServer({
      '/v1/tienda/cart': [{ items: [item()] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER], nextPage: null }],
      '/v1/tienda/purchases': [{ orders: [SHOP_ORDER] }],
      [ORDER_PATH]: [SHOP_ORDER],
    });
    await pay();
    expect(await screen.findByText('Preparándose')).toBeTruthy();
    expect(screen).toHavePathname(`/tienda/pedido/${SHOP_ORDER.id}`);
    expect(calls.find((c) => c.path === '/v1/tienda/purchases')?.body).toEqual({
      lines: [{ variantId: BLUE!.id, quantity: 1 }],
      recipient: SHOP_ORDER.recipient,
      address: SHOP_ORDER.address,
      expectedTotalCents: 2150,
      idempotencyKey: expect.any(String),
    });
    expect(useShopCart.getState().lines).toEqual([]);
  });

  test('sin cuenta de Banco se dice antes de pagar, y se va a abrirla', async () => {
    addToCart(BLUE!, 1800);
    mockServer({
      '/v1/tienda/cart': [{ items: [item()] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER], nextPage: null }],
      '/v1/banco/account': [{ account: null, verified: true, sandbox: true }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/carrito' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Abrir mi cuenta de Banco' }));
    expect(screen).toHavePathname('/banco');
    expect(useShopCart.getState().lines).toHaveLength(1);
  });

  describe('con tarjeta, sin Banco (D-297)', () => {
    const cart = () => ({
      '/v1/tienda/cart': [{ items: [item()] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER], nextPage: null }],
    });
    const bodyOf = (calls: ReturnType<typeof mockServer>, path: string) =>
      calls.find((call) => call.path === `/v1/tienda/${path}`)?.body;
    beforeEach(() => {
      compileWith('social,tienda');
      openPage.mockClear();
      addToCart(BLUE!, 1800);
    });
    afterEach(() => {
      jest.restoreAllMocks();
      Reflect.deleteProperty(globalThis, 'location');
    });

    test('se autoriza en la página del proveedor y se compra con la misma clave', async () => {
      const calls = mockServer({
        ...cart(),
        '/v1/tienda/card-sessions': [{ url: CARD_PAGE }],
        '/v1/tienda/purchases': [{ orders: [SHOP_ORDER] }],
        [ORDER_PATH]: [SHOP_ORDER],
      });
      await renderRouter(routes(), { initialUrl: '/tienda/carrito' });
      await fireEvent.press(await screen.findByRole('button', { name: 'Pagar 21,50 €' }));
      expect(await screen.findByText('Tarjeta')).toBeTruthy();
      expect(screen.getByText(/página segura de Stripe/)).toBeTruthy();
      await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar y pagar' }));
      expect(await screen.findByText('Preparándose')).toBeTruthy();
      expect(openPage).toHaveBeenCalledWith(CARD_PAGE, 'lumen://');
      const { idempotencyKey } = bodyOf(calls, 'purchases') as { idempotencyKey: string };
      expect(bodyOf(calls, 'card-sessions')).toEqual({
        amountCents: 2150,
        idempotencyKey,
        back: { path: '/tienda/carrito', app: true },
      });
      expect(calls.some((call) => call.path.startsWith('/v1/banco'))).toBe(false);
    });

    test('si no se completa en esa página, se dice que no se ha cobrado', async () => {
      mockServer({
        ...cart(),
        '/v1/tienda/card-sessions': [{ url: CARD_PAGE }],
        '/v1/tienda/purchases': [serverFailure(402, 'CARD_DECLINED')],
      });
      await pay();
      expect(await screen.findByText(/no se te ha cobrado nada/)).toBeTruthy();
      expect(useShopCart.getState().lines).toHaveLength(1);
    });

    test('en el navegador se sale a pagar y a la vuelta se sigue la misma compra', async () => {
      const os = jest.replaceProperty(Platform, 'OS', 'web');
      const assign = jest.fn();
      Object.assign(globalThis, { location: { search: '', assign } });
      const calls = mockServer({ ...cart(), '/v1/tienda/card-sessions': [{ url: CARD_PAGE }] });
      await pay();
      await waitFor(() => expect(assign).toHaveBeenCalledWith(CARD_PAGE));
      expect(bodyOf(calls, 'card-sessions')).toMatchObject({
        back: { path: '/tienda/carrito?vuelta=1', app: false },
      });
      expect(bodyOf(calls, 'purchases')).toBeUndefined();
      os.restore();
      Reflect.deleteProperty(globalThis, 'location');
      const again = mockServer({
        ...cart(),
        '/v1/tienda/card-sessions': [{ url: null }],
        '/v1/tienda/purchases': [{ orders: [SHOP_ORDER] }],
        [ORDER_PATH]: [SHOP_ORDER],
      });
      await renderRouter(routes(), { initialUrl: '/tienda/carrito?vuelta=1' });
      await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar y pagar' }));
      expect(await screen.findByText('Preparándose')).toBeTruthy();
      const { idempotencyKey } = bodyOf(calls, 'card-sessions') as { idempotencyKey: string };
      expect(bodyOf(again, 'purchases')).toMatchObject({ idempotencyKey });
    });
  });

  test('si no se sabe el saldo se puede pagar igual: no se dice que falte la cuenta', async () => {
    addToCart(BLUE!, 1800);
    mockServer({
      '/v1/tienda/cart': [{ items: [item()] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER], nextPage: null }],
      '/v1/banco/account': [serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/carrito' });
    expect(await screen.findByRole('button', { name: 'Pagar 21,50 €' })).toBeTruthy();
    expect(screen.queryByText(/necesitas una cuenta de Banco/)).toBeNull();
  });

  test('si se corta al pagar y la compra sí llegó, no se paga otra: se enseña (TIE-03)', async () => {
    addToCart(BLUE!, 1800);
    const first = mockServer({
      '/v1/tienda/cart': [{ items: [item()] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER], nextPage: null }],
      '/v1/tienda/purchases': [serverFailure(500, 'INTERNAL')],
    });
    await pay();
    expect(await screen.findByText(/no se hará dos veces/)).toBeTruthy();
    const { idempotencyKey } = first.find((c) => c.path === '/v1/tienda/purchases')?.body as {
      idempotencyKey: string;
    };
    const again = mockServer({
      [`/v1/tienda/purchases/${idempotencyKey}`]: [{ orderIds: [SHOP_ORDER.id] }],
      [ORDER_PATH]: [SHOP_ORDER],
    });
    // Con otra dirección ya no es la misma compra: antes se pregunta por la que no contestó.
    await act(() => setShipping({ street: 'Carrer Major 1' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar y pagar' }));
    expect(await screen.findByText('Tu compra anterior sí se hizo')).toBeTruthy();
    expect(again.filter((c) => c.path === '/v1/tienda/purchases')).toEqual([]);
    expect(useShopCart.getState().lines).toEqual([]);
  });

  test('si el precio cambia mientras se paga, avisa y no cobra', async () => {
    addToCart(BLUE!, 1800);
    mockServer({
      '/v1/tienda/cart': [{ items: [item()] }, { items: [item({ priceCents: 2000 })] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER], nextPage: null }],
      '/v1/tienda/purchases': [serverFailure(409, 'CONFLICT')],
    });
    await pay();
    expect(await screen.findByText(/El precio o las existencias han cambiado/)).toBeTruthy();
    expect((await screen.findAllByText(/23,50/)).length).toBeGreaterThan(0);
    expect(useShopCart.getState().lines).toHaveLength(1);
  });

  test('un pedido entregado se puede devolver', async () => {
    const delivered: ShopOrder = {
      ...SHOP_ORDER,
      status: 'entregado',
      returnUntil: '2027-01-07T10:00:00.000Z',
    };
    const returning: ShopOrder = {
      ...delivered,
      status: 'devolucion',
      returnUntil: null,
      returnAddress: 'Carrer Nou 1, 25001 Lleida',
    };
    const calls = mockServer({
      [ORDER_PATH]: [delivered],
      [`${ORDER_PATH}/return`]: [returning],
      [`${ORDER_PATH}/return/shipment`]: [
        { ...returning, returnSentAt: '2026-12-26T10:00:00.000Z', returnTracking: 'ZZ9' },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Devolver' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Pedir la devolución' }));
    expect(await screen.findByText('Devolución pedida')).toBeTruthy();
    expect(calls.find((c) => c.path === `${ORDER_PATH}/return`)?.body).toEqual({
      text: '',
      photoIds: [],
    });
    // Se ve a dónde mandarlo y, al decir que ya ha salido, su seguimiento.
    expect(screen.getByText('Taller Nou, Carrer Nou 1, 25001 Lleida')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ya lo he enviado' }));
    await fireEvent.changeText(await screen.findByLabelText('Número de seguimiento'), 'ZZ9');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar el envío' }));
    expect(await screen.findByText('ZZ9')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Me lo quedo' })).toBeNull();
  });

  test('si no llega se reclama, y se ve lo que contesta la tienda', async () => {
    const late: ShopOrder = {
      ...SHOP_ORDER,
      status: 'enviado',
      shippedAt: '2026-12-25T10:00:00.000Z',
      canClaim: true,
    };
    mockServer({
      [ORDER_PATH]: [late],
      [`${ORDER_PATH}/claim`]: [
        {
          ...late,
          status: 'incidencia',
          canClaim: false,
          disputeText: 'Consta como entregado',
          deadline: null,
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'No me ha llegado' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Avisar a la tienda' }));
    expect(await screen.findByText('En revisión')).toBeTruthy();
    expect(screen.getByText('Taller Nou dice: «Consta como entregado»')).toBeTruthy();
    expect(screen.getByText(/Lo revisa el equipo de LUMEN/)).toBeTruthy();
  });

  test('«Ya lo tengo» se confirma y, si el pedido ha cambiado, se enseña como está', async () => {
    const coming: ShopOrder = {
      ...SHOP_ORDER,
      status: 'enviado',
      shippedAt: '2026-12-25T10:00:00.000Z',
      claimFrom: '2026-12-30T10:00:00.000Z',
    };
    mockServer({
      [ORDER_PATH]: [coming, { ...coming, status: 'devuelto', returnedBy: 'tienda' }],
      [`${ORDER_PATH}/reception`]: [serverFailure(409, 'CONFLICT')],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    expect(await screen.findByText(/podrás decirlo desde el 30 de diciembre/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ya lo tengo' }));
    expect(await screen.findByText(/ya no podrás decir que no te ha llegado/)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Ya lo tengo' }).at(-1)!);
    expect(await screen.findByText(/Esto ha cambiado mientras tanto/)).toBeTruthy();
    expect(screen.getByText(/ha aceptado devolverte el dinero/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ya lo tengo' })).toBeNull();
  });

  test('sin dirección de vuelta no se ofrece enviarlo, y se dice hasta cuándo esperar', async () => {
    mockServer({
      [ORDER_PATH]: [{ ...SHOP_ORDER, status: 'devolucion', deadline: '2027-01-02T10:00:00.000Z' }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    expect(await screen.findByText(/tiene hasta el 2 de enero de 2027 para decirte/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ya lo he enviado' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Me lo quedo' })).toBeTruthy();
  });

  test('se opina desde el pedido aunque el producto ya no esté a la venta', async () => {
    const delivered: ShopOrder = { ...SHOP_ORDER, status: 'entregado' };
    const items = delivered.items.map((bought) => ({ ...bought, reviewed: true }));
    const calls = mockServer({
      [ORDER_PATH]: [delivered, { ...delivered, items }],
      [`${PRODUCT_PATH}/reviews`]: [{ reviews: [], canReview: true }],
      [`${PRODUCT_PATH}/review`]: [{ reviews: [], canReview: true }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Opinar sobre Taza de gres' }));
    await fireEvent.press(await screen.findByRole('button', { name: '5 estrellas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar opinión' }));
    expect(await screen.findByText(/Gracias por tu opinión/)).toBeTruthy();
    // Ya no se ofrece como si faltara.
    expect(
      await screen.findByRole('button', { name: 'Cambiar mi opinión sobre Taza de gres' }),
    ).toBeTruthy();
    expect(calls.find((c) => c.path === `${PRODUCT_PATH}/review`)?.body).toMatchObject({
      stars: 5,
    });
  });

  test('de vacaciones, la ficha se ve y no se puede comprar', async () => {
    const shop = { ...SHOP, paused: true };
    mockServer({ [PRODUCT_PATH]: [{ ...PRODUCT, soldOut: true, paused: true, shop }] });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    expect(await screen.findByRole('button', { name: 'De vacaciones' })).toBeDisabled();
    expect(screen.getByText(/ahora no vende/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Comprar' })).toBeNull();
  });

  test('un pedido enseña cuándo dijo la tienda que saldría y lo que LUMEN ha retirado', async () => {
    const items = SHOP_ORDER.items.map((bought) => ({ ...bought, recalled: true }));
    const promisedBy = '2026-12-28T22:59:59.999Z';
    mockServer({ [ORDER_PATH]: [{ ...SHOP_ORDER, promisedBy, items }] });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    expect(await screen.findByText('La tienda dijo que saldría')).toBeTruthy();
    expect(screen.getByText('28 dic 2026')).toBeTruthy();
    expect(screen.getByText('Hemos retirado de la Tienda: Taza de gres')).toBeTruthy();
  });

  test('decidido o caducado, se dice hasta cuándo escribir, y después ya no (R7A-02)', async () => {
    const lapsed: ShopOrder = { ...SHOP_ORDER, status: 'entregado', returnLapsed: true };
    mockServer({
      [ORDER_PATH]: [{ ...lapsed, reviewUntil: '2027-01-14T10:00:00.000Z' }, lapsed],
    });
    const initialUrl = `/tienda/pedido/${SHOP_ORDER.id}`;
    const view = await renderRouter(routes(), { initialUrl });
    expect(await screen.findByText(/hasta el 14 de enero de 2027/)).toBeTruthy();
    await view.unmount();
    await renderRouter(routes(), { initialUrl });
    expect(await screen.findByText(/La devolución se cerró/)).toBeTruthy();
    expect(screen.queryByText(/hasta el/)).toBeNull();
  });

  test('cancelado por retirar algo, dice qué fue de todo lo que llevaba (R7A-08)', async () => {
    const [item] = SHOP_ORDER.items;
    const items = [item!, { ...item!, productId: SHOP.id, name: 'Vela', recalled: true }];
    const order: ShopOrder = {
      ...{ ...SHOP_ORDER, items },
      ...{ status: 'cancelado', cancelledBy: 'lumen', refundedCents: 2150 },
    };
    mockServer({
      [ORDER_PATH]: [order],
      '/v1/tienda/orders': [{ orders: [order], nextPage: null }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    expect(await screen.findByText(/Hemos retirado de la Tienda: Vela\./)).toBeTruthy();
    // En la lista, lo primero entero y cuántas cosas más (R7B-02).
    await renderRouter(routes(), { initialUrl: '/tienda/pedidos' });
    expect(await screen.findByText(/^1 × .+ y 1 más$/)).toBeTruthy();
  });

  test('un producto retirado lo dice, sin «no encontrado»', async () => {
    mockServer({ [PRODUCT_PATH]: [serverFailure(404, 'NOT_FOUND')] });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    expect(await screen.findByText('Ya no está a la venta')).toBeTruthy();
  });

  test('una opinión propia se cambia y se borra', async () => {
    const mine = {
      id: AD_ID,
      stars: 4,
      text: 'Muy bonita',
      mine: true,
      returned: false,
      updatedAt: '2026-12-20T10:00:00.000Z',
    };
    const calls = mockServer({
      [PRODUCT_PATH]: [PRODUCT, PRODUCT],
      [`${PRODUCT_PATH}/reviews`]: [
        { reviews: [mine], canReview: true },
        { reviews: [], canReview: true },
      ],
      [`${PRODUCT_PATH}/review`]: [{ reviews: [], canReview: true }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cambiar mi opinión' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar mi opinión' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar mi opinión' }));
    expect(await screen.findByText('Nadie ha opinado todavía.')).toBeTruthy();
    expect(calls.some((c) => c.path === `${PRODUCT_PATH}/review`)).toBe(true);
  });

  test('con muchas opiniones se leen por páginas y por estrellas', async () => {
    const review = (stars: number, text: string, tail: string) => ({
      id: `01900000-0000-7000-8000-0000000${tail}`,
      stars,
      text,
      mine: false,
      returned: false,
      updatedAt: '2026-12-20T10:00:00.000Z',
    });
    const counts = [2, 0, 0, 0, 30];
    const first = [review(5, 'Preciosa', '0aa01')];
    const calls = mockServer({
      [PRODUCT_PATH]: [PRODUCT],
      [`${PRODUCT_PATH}/reviews`]: [
        { reviews: first, canReview: false, counts, nextPage: 1 },
        { reviews: [review(5, 'Pesa poco', '0aa02')], canReview: false, counts, nextPage: null },
        { reviews: [review(1, 'Llegó rota', '0aa03')], canReview: false, counts, nextPage: null },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    expect(await screen.findByText('Preciosa')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver más' }));
    expect(await screen.findByText('Pesa poco')).toBeTruthy();
    expect(screen.getByText('Preciosa')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^1 estrella.*: 2$/ }));
    expect(await screen.findByText('Llegó rota')).toBeTruthy();
    expect(screen.queryByText('Preciosa')).toBeNull();
    expect(calls.filter((c) => c.path.endsWith('/reviews')).map((c) => c.query)).toEqual([
      undefined,
      expect.stringContaining('page=1'),
      expect.stringContaining('stars=1'),
    ]);
  });

  test('un filtro sin resultados se quita desde la lista vacía', async () => {
    const empty = { products: [], nextPage: null };
    const calls = mockServer({
      '/v1/tienda/products': [
        { products: [PRODUCT_CARD], nextPage: 1, taste: ['hogar'] },
        empty,
        { products: [PRODUCT_CARD], nextPage: null },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/tienda' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Ordenar y filtrar' }));
    await fireEvent.press(await screen.findByRole('switch', { name: 'Solo con envío gratis' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Ver productos' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar filtros' }));
    expect(await screen.findByRole('button', { name: /Taza de gres/ })).toBeTruthy();
    expect(calls.at(-1)?.query).not.toContain('freeShipping');
  });

  test('denunciar un producto exige un motivo', async () => {
    const calls = mockServer({ [PRODUCT_PATH]: [PRODUCT] });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar producto' }));
    await fireEvent.press(await screen.findByRole('button', { name: /No es como lo describen/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `${PRODUCT_PATH}/report`)?.body).toEqual({
        reason: 'fraude',
        text: '',
      }),
    );
  });
});

describe('vender (TIE-07 a TIE-10)', () => {
  const own: OwnProduct = {
    id: PRODUCT.id,
    name: PRODUCT.name,
    description: PRODUCT.description,
    category: 'hogar',
    priceCents: 1800,
    photoIds: PRODUCT.photoIds,
    variants: [BLUE!],
    sold: 12,
    active: true,
    removed: false,
  };
  const panel = (change: Partial<SellerPanel> = {}): SellerPanel => ({
    shop: { ...SHOP, mine: true },
    returnAddress: 'Carrer Nou 1, 25001 Lleida',
    shopRemoved: false,
    needs: null,
    pending: 1,
    toCollectCents: 1880,
    collectedCents: 0,
    orders: [SELLER_ORDER],
    products: [own],
    ...change,
  });

  test('sin la identidad verificada se dice antes de rellenar nada (R7-03)', async () => {
    mockServer({
      '/v1/tienda/seller': [
        panel({ shop: null, pending: 0, toCollectCents: 0, orders: [], products: [] }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/mi-tienda' });
    expect(await screen.findByRole('button', { name: 'Verificar' })).toBeTruthy();
    expect(screen.queryByLabelText('Nombre de la tienda')).toBeNull();
  });

  test('sin Banco, dice en la página del proveedor dónde cobra (D-297)', async () => {
    compileWith('social,tienda');
    openPage.mockClear();
    const url = 'https://connect.stripe.com/setup/1';
    const calls = mockServer({
      '/v1/tienda/seller': [panel({ shop: null, needs: 'cuenta' }), panel({ shop: null })],
      '/v1/tienda/seller/payout-setup': [serverFailure(404, 'ACCOUNT_NOT_FOUND'), { url }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    const go = () => screen.findByRole('button', { name: 'Continuar en Stripe' });
    await fireEvent.press(await go());
    expect(await screen.findByText(/hace falta un correo/)).toBeTruthy();
    await fireEvent.press(await go());
    expect(await screen.findByRole('button', { name: 'Abrir mi tienda' })).toBeTruthy();
    expect(openPage).toHaveBeenCalledWith(url, 'lumen://');
    expect(calls.find((call) => call.path.endsWith('payout-setup'))?.body).toEqual({
      back: { path: '/tienda/vender', app: true },
    });
  });

  test('sin tienda explica la comisión y se abre con sus datos', async () => {
    useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
    const none = panel({
      shop: null,
      returnAddress: '',
      pending: 0,
      toCollectCents: 0,
      orders: [],
      products: [],
    });
    const calls = mockServer({
      '/v1/tienda/seller': [none, none, panel()],
      '/v1/tienda/seller/shop': [{ ...SHOP, mine: true }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    expect(await screen.findByText(/se queda el 10 % del precio/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir mi tienda' }));
    await fireEvent.changeText(await screen.findByLabelText('Nombre de la tienda'), 'Taller Nou');
    await fireEvent.changeText(screen.getByLabelText('Precio del envío en euros'), '3,50');
    // Sin dirección para las devoluciones no se puede abrir.
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await fireEvent.changeText(
      screen.getByLabelText('Dirección para devoluciones'),
      'Carrer Nou 1, 25001 Lleida',
    );
    // Ni sin decir quién vende, con un NIF que esté bien (NUC-06).
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    const legalName = 'Razón social, o tu nombre y apellidos';
    await fireEvent.changeText(screen.getByLabelText(legalName), 'Taller Nou, SL');
    await fireEvent.changeText(screen.getByLabelText('Correo para tus clientes'), 'hola@nou.cat');
    const taxId = screen.getByLabelText('NIF');
    await fireEvent.changeText(taxId, 'B12345670');
    await fireEvent(taxId, 'blur');
    expect(await screen.findByText(/Ese NIF no es correcto/)).toBeTruthy();
    await fireEvent.changeText(taxId, 'b-12345674');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/tienda/seller/shop')?.body).toEqual({
        name: 'Taller Nou',
        description: '',
        returnAddress: 'Carrer Nou 1, 25001 Lleida',
        shippingCents: 350,
        dispatchDays: 2,
        business: { legalName: 'Taller Nou, SL', taxId: 'B12345674', email: 'hola@nou.cat' },
      }),
    );
  });

  test('una venta dice lo que se cobra y se marca como enviada', async () => {
    const calls = mockServer({
      '/v1/tienda/seller': [
        panel(),
        panel({ pending: 0, orders: [{ ...SELLER_ORDER, status: 'enviado' }] }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    await fireEvent.press(await screen.findByRole('button', { name: /Taza de gres \(Azul\)/ }));
    expect(await screen.findByText('Por venir de un anuncio (5 %)')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Número de seguimiento'), 'AB123');
    await fireEvent.press(screen.getByRole('button', { name: 'Marcar como enviado' }));
    expect(await screen.findByText(/^En camino/)).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/shipment'))?.body).toEqual({ tracking: 'AB123' });
  });

  test('sin número de seguimiento se pregunta antes de enviarla', async () => {
    const calls = mockServer({ '/v1/tienda/seller': [panel(), panel({ pending: 0, orders: [] })] });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    await fireEvent.press(await screen.findByRole('button', { name: /Taza de gres \(Azul\)/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Marcar como enviado' }));
    expect(await screen.findByText(/no podrás demostrar que lo mandaste/)).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/shipment'))).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar sin seguimiento' }));
    expect(await screen.findByText('Hecho. La venta está al día.')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/shipment'))?.body).toEqual({ tracking: '' });
  });

  test('desde un aviso o un cobro se abre esa venta', async () => {
    mockServer({
      '/v1/tienda/seller/orders': [{ orders: [], nextPage: null }],
      [`/v1/tienda/seller/orders/${SELLER_ORDER.id}`]: [
        { ...SELLER_ORDER, status: 'entregado', paid: true, waiting: false },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/ventas?venta=${SELLER_ORDER.id}` });
    expect(await screen.findByText(/^Ya la has cobrado/)).toBeTruthy();
  });

  test('si esa venta no se puede abrir se dice, y se reintenta', async () => {
    mockServer({
      '/v1/tienda/seller/orders': [{ orders: [], nextPage: null }],
      [`/v1/tienda/seller/orders/${SELLER_ORDER.id}`]: [
        serverFailure(500, 'INTERNAL'),
        SELLER_ORDER,
      ],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/ventas?venta=${SELLER_ORDER.id}` });
    expect(await screen.findByText('No se ha podido abrir la venta.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Número de seguimiento')).toBeTruthy();
    expect(screen.queryByText('No se ha podido abrir la venta.')).toBeNull();
  });

  test('si alguien devuelve algo y falta la dirección, se pide', async () => {
    const waiting = { ...SELLER_ORDER, status: 'devolucion' as const };
    const calls = mockServer({
      '/v1/tienda/seller': [panel({ returnAddress: '', orders: [waiting] })],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    expect(await screen.findByText('Falta tu dirección de devoluciones')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /Taza de gres \(Azul\)/ }));
    expect(await screen.findByText(/quiere devolverlo y no sabe a dónde/)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Añadir mi dirección' }).at(-1)!);
    const address = await screen.findByLabelText('Dirección para devoluciones');
    await fireEvent.changeText(address, 'Carrer Nou 1, Lleida');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await fireEvent.changeText(address, 'Carrer Nou 1, 25001 Lleida');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/tienda/seller/return-address')?.body).toEqual({
        returnAddress: 'Carrer Nou 1, 25001 Lleida',
      }),
    );
  });

  test('con muchas por atender lleva a todas, y dice si está de vacaciones', async () => {
    const sales = '/v1/tienda/seller/orders';
    const calls = mockServer({
      '/v1/tienda/seller': [panel({ shop: { ...SHOP, mine: true, paused: true }, pending: 30 })],
      [sales]: [{ orders: [SELLER_ORDER], nextPage: null }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    expect(await screen.findByText('Tu tienda está de vacaciones')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver las 30 por atender' }));
    expect(await screen.findByText('Lo que vence antes, primero')).toBeTruthy();
    expect(calls.find((c) => c.path === sales)?.query).toContain('waiting=1');
  });

  test('una tienda retirada lo dice y lleva a la decisión', async () => {
    mockServer({ '/v1/tienda/seller': [panel({ shopRemoved: true })] });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    expect(await screen.findByText('LUMEN ha retirado tu tienda')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver la decisión' }));
    expect(screen).toHavePathname('/seguridad/denuncias');
  });

  test('desde una venta se pide ayuda con su número (R7A-03)', async () => {
    const lapsed = { ...SELLER_ORDER, status: 'entregado' as const, waiting: false };
    mockServer({
      '/v1/tienda/seller/orders': [{ orders: [], nextPage: null }],
      [`/v1/tienda/seller/orders/${SELLER_ORDER.id}`]: [{ ...lapsed, returnLapsed: true }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/ventas?venta=${SELLER_ORDER.id}` });
    expect(await screen.findByText(/no lo mandó a tiempo: cobras esta venta/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir ayuda' }));
    await waitFor(() => expect(screen).toHavePathname('/ayuda/nuevo'));
    expect(screen).toHaveSearchParams({ tema: 'tienda', asunto: 'Pedido 00000F41' });
  });

  test('en revisión sin haber contestado, aún puede explicar su versión', async () => {
    const reviewed = { ...SELLER_ORDER, status: 'incidencia' as const, deadline: null };
    const calls = mockServer({ '/v1/tienda/seller': [panel({ orders: [reviewed] })] });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    await fireEvent.press(await screen.findByRole('button', { name: /Taza de gres \(Azul\)/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Explicar mi versión' }));
    await fireEvent.changeText(await screen.findByLabelText('Qué ha pasado'), 'Salió el lunes');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir que lo revise LUMEN' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/dispute'))?.body).toEqual({
        text: 'Salió el lunes',
      }),
    );
  });

  test('sin identidad verificada lleva a verificarla antes de rellenar nada', async () => {
    mockServer({
      '/v1/tienda/seller': [panel({ shop: null, needs: 'identidad', orders: [], products: [] })],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Verificar mi identidad' }));
    expect(screen).toHavePathname('/verificacion');
  });

  test('ante una reclamación se puede pedir que lo revise LUMEN', async () => {
    const claimed = { ...SELLER_ORDER, status: 'incidencia' as const, claimText: 'No está' };
    const calls = mockServer({ '/v1/tienda/seller': [panel({ orders: [claimed] })] });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    await fireEvent.press(await screen.findByRole('button', { name: /Taza de gres \(Azul\)/ }));
    expect(await screen.findByText('Quien compró dice: «No está»')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'No estoy de acuerdo' }));
    await fireEvent.changeText(await screen.findByLabelText('Qué ha pasado'), 'Consta entregado');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir que lo revise LUMEN' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/dispute'))?.body).toEqual({
        text: 'Consta entregado',
      }),
    );
  });

  test('los anuncios de una tienda piden un reel propio, sin etiquetar nada', async () => {
    mockServer({
      '/v1/tienda/seller': [panel()],
      [`/v1/social/venues/${SHOP.id}/ads`]: [
        {
          ads: [],
          reels: [],
          products: [
            {
              kind: 'producto',
              id: PRODUCT.id,
              name: PRODUCT.name,
              priceCents: 1800,
              venueId: SHOP.id,
              venueName: SHOP.name,
            },
          ],
          privateAccount: false,
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    await fireEvent.press(await screen.findByRole('button', { name: /Anuncios en reels/ }));
    expect(await screen.findByText(/un reel en el que se vea lo que vendes/)).toBeTruthy();
  });

  test('un producto se edita con sus opciones y se quita de la venta', async () => {
    const calls = mockServer({ [`/v1/tienda/seller/products/${own.id}`]: [own, {}] });
    await renderRouter(routes(), { initialUrl: `/tienda/editar/${own.id}` });
    await fireEvent.press(await screen.findByRole('switch', { name: 'A la venta' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/active'))?.body).toEqual({ active: false }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir una opción' }));
    await fireEvent.changeText(screen.getByLabelText('Opción 2'), 'Verde');
    expect(screen.getByText('Falta decir cuántas tienes.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Unidades 2'), '4');
    await fireEvent.changeText(screen.getByLabelText('Precio en euros'), '19,90');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.findLast((c) => c.path.endsWith(`/products/${own.id}`))?.body).toMatchObject({
        priceCents: 1990,
        variants: [
          { id: BLUE!.id, name: 'Azul', stock: 3, seenStock: 3 },
          { name: 'Verde', stock: 4 },
        ],
      }),
    );
  });

  test('al quedar una sola opción conserva su nombre', async () => {
    const red = { id: 'de0f0001-0000-7000-8000-000000000001', name: 'Rojo', stock: 2 };
    const calls = mockServer({
      [`/v1/tienda/seller/products/${own.id}`]: [{ ...own, variants: [BLUE!, red] }, {}],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/editar/${own.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar la opción 2' }));
    expect(screen.getByDisplayValue('Azul')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.findLast((c) => c.path.endsWith(`/products/${own.id}`))?.body).toMatchObject({
        variants: [{ id: BLUE!.id, name: 'Azul' }],
      }),
    );
  });
});
