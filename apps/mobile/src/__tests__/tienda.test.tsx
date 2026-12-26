import type { CartItem, OwnProduct, SellerPanel, ShopOrder } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { addToCart, priceShopCart, resetShopCart, useShopCart } from '@/pillars/tienda/cartStore';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { PRODUCT, PRODUCT_CARD, SELLER_ORDER, SHOP, SHOP_ORDER } from '@/testing/tiendaFixtures';
import { useSession } from '@/state/session';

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
        { variantId: BLUE!.id, quantity: 5 },
        { variantId: WHITE!.id, quantity: 1 },
        { variantId: AD_ID, quantity: 2 },
      ],
      [item(), item({ variantId: AD_ID, priceCents: 500, shop: other })],
    );
    expect(priced).toMatchObject({
      changed: true,
      subtotalCents: 3 * 1800 + 2 * 500,
      shippingCents: 350,
      totalCents: 6750,
    });
    expect(priced.groups.map((group) => group.shop.name)).toEqual(['Taller Nou', 'Otra']);
  });

  test('la línea recuerda el anuncio y todo se borra al cerrar sesión', async () => {
    addToCart(BLUE!.id, AD_ID);
    addToCart(BLUE!.id);
    expect(useShopCart.getState().lines).toEqual([
      { variantId: BLUE!.id, quantity: 2, adId: AD_ID },
    ]);
    useShopCart.setState({ address: SHOP_ORDER.address });
    await useSession.getState().signOut();
    expect(useShopCart.getState()).toMatchObject({ lines: [], address: '' });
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
      '/v1/tienda/products': [list, list, { products: [], nextPage: null }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda' });
    expect(await screen.findByRole('button', { name: /Taza de gres/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hogar' }));
    await waitFor(() => expect(calls.at(-1)?.query).toContain('category=hogar'));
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
    expect(await screen.findByText('Elige una opción')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Blanca' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Azul' }));
    expect(await screen.findByText('Quedan 3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Comprar' }));
    expect(screen).toHavePathname('/tienda/carrito');
    expect(useShopCart.getState().lines).toEqual([{ variantId: BLUE!.id, quantity: 1 }]);
  });

  test('se paga lo que se ve, con la dirección del último pedido, y se abre el pedido', async () => {
    addToCart(BLUE!.id, AD_ID);
    const calls = mockServer({
      '/v1/tienda/cart': [{ items: [item()] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER] }],
      '/v1/tienda/purchases': [{ orders: [SHOP_ORDER] }],
      [ORDER_PATH]: [SHOP_ORDER],
    });
    await pay();
    expect(await screen.findByText('Preparándose')).toBeTruthy();
    expect(screen).toHavePathname(`/tienda/pedido/${SHOP_ORDER.id}`);
    expect(calls.find((c) => c.path === '/v1/tienda/purchases')?.body).toEqual({
      lines: [{ variantId: BLUE!.id, quantity: 1, adId: AD_ID }],
      recipient: SHOP_ORDER.recipient,
      address: SHOP_ORDER.address,
      expectedTotalCents: 2150,
      idempotencyKey: expect.any(String),
    });
    expect(useShopCart.getState().lines).toEqual([]);
  });

  test('si el precio cambia mientras se paga, avisa y no cobra', async () => {
    addToCart(BLUE!.id);
    mockServer({
      '/v1/tienda/cart': [{ items: [item()] }, { items: [item({ priceCents: 2000 })] }],
      '/v1/tienda/orders': [{ orders: [SHOP_ORDER] }],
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
    const calls = mockServer({
      [ORDER_PATH]: [delivered, { ...delivered, status: 'devolucion', returnUntil: null }],
    });
    await renderRouter(routes(), { initialUrl: `/tienda/pedido/${SHOP_ORDER.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Devolver' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Pedir la devolución' }));
    expect(await screen.findByText('Devolución pedida')).toBeTruthy();
    expect(calls.find((c) => c.path === `${ORDER_PATH}/return`)?.body).toEqual({ text: '' });
  });

  test('denunciar un producto exige un motivo', async () => {
    const calls = mockServer({ [PRODUCT_PATH]: [PRODUCT] });
    await renderRouter(routes(), { initialUrl: `/tienda/producto/${PRODUCT.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar producto' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Fraude o estafa' }));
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

  test('sin tienda explica la comisión y se abre con sus datos', async () => {
    useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
    const none = panel({ shop: null, pending: 0, toCollectCents: 0, orders: [], products: [] });
    const calls = mockServer({
      '/v1/tienda/seller': [none, none, panel()],
      '/v1/tienda/seller/shop': [{ ...SHOP, mine: true }],
    });
    await renderRouter(routes(), { initialUrl: '/tienda/vender' });
    expect(await screen.findByText(/se queda el 10 % de cada venta/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir mi tienda' }));
    await fireEvent.changeText(await screen.findByLabelText('Nombre de la tienda'), 'Taller Nou');
    await fireEvent.changeText(screen.getByLabelText('Precio del envío en euros'), '3,50');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/tienda/seller/shop')?.body).toEqual({
        name: 'Taller Nou',
        description: '',
        shippingCents: 350,
        dispatchDays: 2,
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
    expect(await screen.findByText('Por venir de un anuncio')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Número de seguimiento'), 'AB123');
    await fireEvent.press(screen.getByRole('button', { name: 'Marcar como enviado' }));
    expect(await screen.findByText('En camino')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/shipment'))?.body).toEqual({ tracking: 'AB123' });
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
    const calls = mockServer({ '/v1/tienda/seller': [panel()] });
    await renderRouter(routes(), { initialUrl: `/tienda/editar/${own.id}` });
    await fireEvent.press(await screen.findByRole('switch', { name: 'A la venta' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/active'))?.body).toEqual({ active: false }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir una opción' }));
    await fireEvent.changeText(screen.getByLabelText('Opción 2'), 'Verde');
    await fireEvent.changeText(screen.getByLabelText('Unidades 2'), '4');
    await fireEvent.changeText(screen.getByLabelText('Precio en euros'), '19,90');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith(`/products/${own.id}`))?.body).toMatchObject({
        priceCents: 1990,
        variants: [
          { id: BLUE!.id, name: 'Azul', stock: 3 },
          { name: 'Verde', stock: 4 },
        ],
      }),
    );
  });
});
