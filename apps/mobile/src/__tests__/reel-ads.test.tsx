import type { ReelAd, Restaurant, VenueAds } from '@lumen/contracts';
import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { resetCart, useCart } from '@/pillars/comida/cartStore';
import { usePostDraft } from '@/pillars/social/draft';
import { NO_ADS, withAds } from '@/pillars/social/reelAds';
import { resetShopCart, useShopCart } from '@/pillars/tienda/cartStore';
import { CARD } from '@/testing/comidaFixtures';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { page, photo, post } from '@/testing/socialFixtures';
import { PRODUCT as SHOP_PRODUCT } from '@/testing/tiendaFixtures';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const VENUE_ID = CARD.id;
const reel = (tail: string) =>
  post({
    id: id(tail),
    reel: true,
    caption: `Reel ${tail}`,
    media: [{ ...photo(id(tail), 1080, 1920), kind: 'video', durationMs: 9000 }],
  });
const PRODUCT = {
  kind: 'plato' as const,
  id: id('00d01'),
  name: 'Fricandó',
  priceCents: 1450,
  venueId: VENUE_ID,
  venueName: 'Can Segre',
};
const AD: ReelAd = {
  id: id('00ad1'),
  post: reel('00c01'),
  product: PRODUCT,
  personalized: true,
  consented: true,
};
const RESTAURANT: Restaurant = {
  ...CARD,
  description: 'Cocina catalana de mercado.',
  address: 'Carrer Major 12, Lleida',
  sections: [
    {
      name: 'Principales',
      dishes: [
        {
          id: PRODUCT.id,
          name: PRODUCT.name,
          description: 'Ternera guisada con setas.',
          priceCents: PRODUCT.priceCents,
          allergens: ['gluten'],
          traces: [],
          diets: [],
        },
      ],
    },
  ],
};
const EVENTS = `/v1/social/ads/${AD.id}/events`;

beforeEach(() => {
  compileWith();
  signedIn();
  resetCart();
  resetShopCart();
});

describe('hueco de los anuncios (EMP-06)', () => {
  const posts = Array.from({ length: 7 }, (_, i) => reel(`00e0${i}`));
  const second = { ...AD, id: id('00ad2'), post: reel('00c02') };
  const keys = (hidden: string[]) =>
    withAds(posts, { ads: [AD, second], every: 3 }, new Set(hidden)).map(({ key }) => key);

  test('sale uno cada tantos reels, y sin anuncios el feed queda igual', () => {
    expect(keys([]).map((key) => key.startsWith('ad:'))).toEqual(
      [0, 0, 0, 1, 0, 0, 0, 1, 0].map(Boolean),
    );
    expect(withAds(posts, NO_ADS, new Set())).toHaveLength(posts.length);
  });

  test('el mismo vídeo no sale como anuncio y como publicación', () => {
    const [first, ...rest] = posts;
    const own = { ...AD, post: first! };
    const shown = withAds(posts, { ads: [own], every: 3 }, new Set());
    expect(shown.some(({ ad }) => ad)).toBe(false);
    const later = withAds([...rest, first!], { ads: [own], every: 3 }, new Set());
    expect(later.filter((entry) => entry.post.id === first!.id)).toHaveLength(1);
  });

  test('si el reel de un anuncio ya se ha visto, el hueco es para el siguiente', () => {
    const own = { ...AD, post: posts[0]! };
    const shown = withAds(posts, { ads: [own, second], every: 3 }, new Set());
    expect(shown.map(({ key }) => key).indexOf(`ad:${second.id}`)).toBe(3);
  });

  test('ocultar uno cierra su hueco sin adelantar el siguiente', () => {
    expect(keys([AD.id]).indexOf(`ad:${second.id}`)).toBe(6);
  });
});

describe('anuncio dentro de Reels (EMP-06)', () => {
  const open = async (responses: Record<string, unknown[]> = {}) => {
    const calls = mockServer({
      '/v1/social/reels': [page([reel('00e01')])],
      '/v1/social/reels/ads': [{ ads: [AD], every: 1 }],
      ...responses,
    });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    // Solo se pinta la pantalla a la vista: se desliza hasta la siguiente, que es la del anuncio.
    const [first] = await screen.findAllByText('Sonido original · Jordi Mas');
    const frame = { width: 390, height: 844 };
    await fireEvent(first!, 'contentSizeChange', frame.width, frame.height * 2);
    await fireEvent.scroll(first!, {
      nativeEvent: {
        contentOffset: { x: 0, y: frame.height },
        contentSize: { ...frame, height: frame.height * 2 },
        layoutMeasurement: frame,
      },
    });
    return calls;
  };

  test('se marca como publicidad y se compra sin salir del vídeo', async () => {
    const calls = await open({ [`/v1/comida/restaurants/${VENUE_ID}`]: [RESTAURANT] });
    expect(await screen.findByText('Publicidad')).toBeTruthy();
    expect(screen.getByText('14,50 € · Can Segre')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Comprar Fricandó' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir · 14,50 €' }));
    expect(useCart.getState()).toMatchObject({
      restaurantId: VENUE_ID,
      lines: [{ dishId: PRODUCT.id, quantity: 1 }],
    });
    expect(screen).toHavePathname('/comida/carrito');
    expect(calls.filter((c) => c.path === EVENTS).map((c) => c.body)).toContainEqual({
      event: 'abierto',
    });
  });

  test('lo de la Tienda se paga sin pasar por el carrito', async () => {
    const { id: productId, name, priceCents, shop, variants } = SHOP_PRODUCT;
    const product = { kind: 'producto' as const, id: productId, name, priceCents };
    const sold = { ...product, venueId: shop.id, venueName: shop.name };
    const ad = { ...AD, product: { ...sold, photoId: SHOP_PRODUCT.photoId, shippingCents: 0 } };
    await open({
      '/v1/social/reels/ads': [{ ads: [ad], every: 1 }],
      [`/v1/tienda/products/${productId}`]: [SHOP_PRODUCT],
    });
    expect(await screen.findByText('Envío gratis')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comprar Taza de gres' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Azul' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Comprar' }));
    expect(screen).toHavePathname('/tienda/comprar');
    expect(screen).toHaveSearchParams({
      opcion: variants[0]!.id,
      visto: String(priceCents),
    });
    expect(useShopCart.getState().lines).toEqual([]);
  });

  test('explica por qué sale y deja de verse si se pide', async () => {
    const calls = await open();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Publicidad. ¿Por qué veo este anuncio?' }),
    );
    expect(await screen.findByText(/porque aceptaste la publicidad personalizada/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'No volver a verlo' }));
    await waitFor(() => expect(screen.queryByText('Publicidad')).toBeNull());
    expect(calls.filter((c) => c.path === EVENTS).at(-1)?.body).toEqual({ event: 'oculto' });
  });

  test('con el permiso dado y sin gustos que casen no pide aceptarlo otra vez', async () => {
    await open({ '/v1/social/reels/ads': [{ ads: [{ ...AD, personalized: false }], every: 1 }] });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Publicidad. ¿Por qué veo este anuncio?' }),
    );
    expect(await screen.findByText(/ha salido sin usar tus gustos/)).toBeTruthy();
  });

  test('si el plato ya no está, lo dice en vez de venderlo', async () => {
    await open({ [`/v1/comida/restaurants/${VENUE_ID}`]: [{ ...RESTAURANT, sections: [] }] });
    await fireEvent.press(await screen.findByRole('button', { name: 'Comprar Fricandó' }));
    expect(await screen.findByText('Este plato ya no está a la venta.')).toBeTruthy();
  });

  test('si los anuncios fallan, los reels se ven igual', async () => {
    await open({ '/v1/social/reels/ads': [serverFailure(404, 'NOT_FOUND')] });
    expect(screen.queryByText('Publicidad')).toBeNull();
  });
});

describe('anuncios de un restaurante (EMP-06)', () => {
  const ADS = `/v1/social/venues/${VENUE_ID}/ads`;
  const own: VenueAds['ads'][number] = {
    id: AD.id,
    post: AD.post,
    product: PRODUCT,
    active: true,
    state: 'activo',
    views: 120,
    opens: 1,
    sales: 0,
    salesCents: 0,
    commissionCents: 0,
  };
  const venue = (change: Partial<VenueAds> = {}): VenueAds => ({
    ads: [],
    stopped: [],
    reels: [reel('00c01')],
    products: [PRODUCT],
    privateAccount: false,
    ...change,
  });
  const initialUrl = `/social/anuncios/${VENUE_ID}?nombre=Can%20Segre`;

  test('se crea con un reel y un plato', async () => {
    const calls = mockServer({ [ADS]: [venue(), null, venue({ ads: [own] })] });
    await renderRouter(routes(), { initialUrl });
    expect(await screen.findByText('Aún no tienes anuncios')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Nuevo anuncio' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Fricandó/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar anuncio' }));
    expect(await screen.findByText('Saliendo · 120 vistas · 1 vez abierto')).toBeTruthy();
    expect(calls.find((c) => c.path === ADS && c.body)?.body).toEqual({
      postId: AD.post.id,
      productId: PRODUCT.id,
    });
  });

  test('se pausa y se quita', async () => {
    const calls = mockServer({
      [ADS]: [venue({ ads: [own] }), venue({ ads: [{ ...own, active: false }] }), venue()],
    });
    await renderRouter(routes(), { initialUrl });
    await fireEvent.press(await screen.findByRole('switch', { name: /Fricandó/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `/v1/social/ads/${AD.id}`)?.body).toEqual({
        active: false,
      }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar anuncio Fricandó' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar anuncio' }));
    expect(await screen.findByText('Aún no tienes anuncios')).toBeTruthy();
  });

  test('sin reels avisa de la cuenta privada y lleva a grabar uno', async () => {
    mockServer({ [ADS]: [venue({ reels: [], privateAccount: true })] });
    await renderRouter(routes(), { initialUrl });
    expect(await screen.findByText('Tu cuenta es privada')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Crear un reel' }));
    // Directo a grabar en modo reel, con el restaurante ya etiquetado (R7B-01).
    await waitFor(() => expect(screen).toHavePathname('/social/camara'));
    expect(screen).toHaveSearchParams(expect.objectContaining({ modo: 'reel' }));
    expect(usePostDraft.getState().tag).toMatchObject({ kind: 'restaurante' });
  });
});

describe('anuncios de una tienda (EMP-06)', () => {
  const { id: productId, name, priceCents, shop, photoId } = SHOP_PRODUCT;
  const ADS = `/v1/social/venues/${shop.id}/ads`;
  const product = {
    kind: 'producto' as const,
    id: productId,
    name,
    priceCents,
    venueId: shop.id,
    venueName: shop.name,
    photoId,
    shippingCents: 0,
  };
  const ad: VenueAds['ads'][number] = {
    id: AD.id,
    post: AD.post,
    product,
    active: true,
    state: 'activo',
    views: 3,
    opens: 2,
    sales: 2,
    salesCents: 3600,
    commissionCents: 180,
  };
  const venue = (change: Partial<VenueAds> = {}): VenueAds => ({
    ads: [],
    stopped: [],
    reels: [reel('00c01'), reel('00c02')],
    products: [product],
    privateAccount: false,
    ...change,
  });
  const initialUrl = `/social/anuncios/${shop.id}?nombre=Taller%20Nou&tipo=tienda`;

  test('con el reel y el producto ya elegidos solo falta publicarlo, con su coste a la vista', async () => {
    const calls = mockServer({ [ADS]: [venue(), null, venue()] });
    const chosen = `&producto=${productId}&reel=${id('00c02')}`;
    await renderRouter(routes(), { initialUrl: initialUrl + chosen });
    expect(await screen.findByText(/^Si vende, pagas el 15 %/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar anuncio' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === ADS && c.body)?.body).toEqual({
        postId: id('00c02'),
        productId,
      }),
    );
  });

  test('de vacaciones se distingue cada anuncio y se dice por qué no hay otro', async () => {
    mockServer({
      [ADS]: [venue({ products: [], ads: [{ ...ad, state: 'vacaciones' }] })],
    });
    await renderRouter(routes(), { initialUrl });
    expect(await screen.findByRole('switch', { name: /Taza de gres/ })).toBeTruthy();
    expect(screen.getByText(/tu tienda está de vacaciones/)).toBeTruthy();
    expect(screen.getByText(/termina las vacaciones de la tienda/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nuevo anuncio' })).toBeNull();
  });

  test('al quitarlo dice que aún puede cobrarse y lo deja en «Anteriores»', async () => {
    mockServer({ [ADS]: [venue({ ads: [ad] }), venue({ stopped: [ad] })] });
    await renderRouter(routes(), { initialUrl });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Quitar anuncio Taza de gres' }),
    );
    expect(await screen.findByText(/esa venta aún lleva el 5 % del anuncio/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar anuncio' }));
    expect(await screen.findByText('Anteriores')).toBeTruthy();
    expect(screen.getByText(/2 unidades vendidas por 36,00 € · comisión del anuncio/)).toBeTruthy();
  });

  test('«Crear un reel» abre la cámara para grabarlo', async () => {
    mockServer({ [ADS]: [venue({ reels: [] })] });
    await renderRouter(routes(), { initialUrl });
    await fireEvent.press(await screen.findByRole('button', { name: 'Crear un reel' }));
    await waitFor(() => expect(screen).toHavePathname('/social/camara'));
    expect(screen).toHaveSearchParams({ id: shop.id, modo: 'reel' });
  });
});
