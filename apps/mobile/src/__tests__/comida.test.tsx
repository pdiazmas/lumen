import type { Address, Order, Restaurant, RestaurantCard } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  resetCart,
  modeFor,
  priceCart,
  repeatOrder,
  setLine,
  setMode,
  useCart,
} from '@/pillars/comida/cartStore';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

// En las pruebas no hay módulo nativo: la clave de operación sale del generador de Node.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const CARD: RestaurantCard = {
  id: id('004a1'),
  name: 'Can Segre',
  cuisine: 'catalana',
  priceLevel: 2,
  prepMinutes: 20,
  deliveryFeeCents: 190,
  delivery: true,
  pickup: true,
  open: true,
  closesAt: '23:30',
};
const FRICANDO = {
  id: id('004b1'),
  name: 'Fricandó amb moixernons',
  description: 'Ternera guisada con setas.',
  priceCents: 1450,
  allergens: ['gluten', 'sulfitos'] as const,
  traces: ['frutos-secos'] as const,
  diets: [],
};
const ESCALIVADA = {
  id: id('004b2'),
  name: 'Escalivada',
  description: 'Pimiento, berenjena y cebolla asados.',
  priceCents: 890,
  allergens: [],
  traces: [],
  diets: ['vegano', 'sin-gluten'] as const,
};
const RESTAURANT: Restaurant = {
  ...CARD,
  description: 'Cocina catalana de mercado.',
  address: 'Carrer Major 12, Lleida',
  sections: [
    {
      name: 'Entrantes',
      dishes: [{ ...ESCALIVADA, allergens: [], traces: [], diets: [...ESCALIVADA.diets] }],
    },
    {
      name: 'Principales',
      dishes: [{ ...FRICANDO, allergens: [...FRICANDO.allergens], traces: [...FRICANDO.traces] }],
    },
  ],
};
const order = (change: Partial<Order> = {}): Order => ({
  id: id('004c1'),
  restaurantId: CARD.id,
  restaurantName: CARD.name,
  mode: 'domicilio',
  status: 'recibido',
  items: [
    {
      name: FRICANDO.name,
      quantity: 2,
      unitPriceCents: 1450,
      note: 'Sin sal',
      dishId: FRICANDO.id,
    },
  ],
  address: 'Carrer Nou 3, 2n 1a',
  instructions: 'Timbre 2-1',
  contactless: false,
  subtotalCents: 2900,
  deliveryFeeCents: 190,
  totalCents: 3090,
  refundedCents: 0,
  acceptedAt: '2026-12-21T20:02:00.000Z',
  readyAt: '2026-12-21T20:22:00.000Z',
  etaAt: '2026-12-21T20:37:00.000Z',
  cancellation: { allowed: true, refundCents: 3090 },
  createdAt: '2026-12-21T20:00:00.000Z',
  ...change,
});
const HOME: Address = {
  id: id('004d1'),
  label: 'Casa',
  line: 'Carrer Nou 3, 2n 1a',
  instructions: 'Timbre 2-1',
  contactless: true,
};
const RESTAURANT_PATH = `/v1/comida/restaurants/${CARD.id}`;
const ORDER_PATH = `/v1/comida/orders/${order().id}`;
const UUID = /^[0-9a-f-]{36}$/;
/** Las pantallas que recargan al volver piden dos veces al abrirse. */
const twice = <T,>(value: T) => [value, value];

beforeEach(() => {
  signedIn();
  resetCart();
});

describe('carrito (los precios los pone la carta de ahora)', () => {
  test('suma en céntimos, quita lo que ya no está y respeta lo que ofrece el restaurante', () => {
    setLine(CARD.id, { dishId: FRICANDO.id, quantity: 2, note: '' });
    setLine(CARD.id, { dishId: id('004bf'), quantity: 1, note: '' });
    expect(priceCart(useCart.getState(), RESTAURANT)).toMatchObject({
      count: 2,
      subtotalCents: 2900,
      deliveryFeeCents: 190,
      totalCents: 3090,
    });
    setMode('recoger');
    expect(priceCart(useCart.getState(), RESTAURANT).totalCents).toBe(2900);
    expect(modeFor('recoger', { delivery: true, pickup: false })).toBe('domicilio');
    expect(modeFor('domicilio', { delivery: false, pickup: true })).toBe('recoger');
  });

  test('es de un solo restaurante y se vacía al quitar el último plato', () => {
    setLine(CARD.id, { dishId: FRICANDO.id, quantity: 2, note: '' });
    setLine(id('004a2'), { dishId: id('004b9'), quantity: 1, note: '' });
    expect(useCart.getState()).toMatchObject({
      restaurantId: id('004a2'),
      lines: [{ quantity: 1 }],
    });
    setLine(id('004a2'), { dishId: id('004b9'), quantity: 0, note: '' });
    expect(useCart.getState()).toMatchObject({ restaurantId: null, lines: [] });
  });

  test('repetir un pedido deja fuera los platos que ya no están en la carta', () => {
    const gone = {
      name: 'Plato retirado',
      quantity: 1,
      unitPriceCents: 500,
      note: '',
      dishId: null,
    };
    repeatOrder(order({ mode: 'recoger', items: [...order().items, gone] }));
    expect(useCart.getState()).toMatchObject({
      restaurantId: CARD.id,
      mode: 'recoger',
      lines: [{ dishId: FRICANDO.id, quantity: 2, note: 'Sin sal' }],
      delivery: { address: '' },
    });
    repeatOrder(order());
    expect(useCart.getState().delivery).toEqual({
      address: 'Carrer Nou 3, 2n 1a',
      instructions: 'Timbre 2-1',
      contactless: false,
    });
  });
});

describe('Portada (COM-02)', () => {
  test('enseña el pedido en marcha y los restaurantes, y filtra por cocina y forma de pedir', async () => {
    const closed = {
      ...CARD,
      id: id('004a2'),
      name: 'Nori Sushi',
      cuisine: 'japonesa',
      open: false,
    };
    const calls = mockServer({
      '/v1/comida/restaurants': [{ restaurants: [CARD, closed] }, { restaurants: [closed] }],
      '/v1/comida/orders': twice({ orders: [order({ status: 'en-cocina' })] }),
    });
    await renderRouter(routes(), { initialUrl: '/comida' });
    expect(await screen.findByText('Can Segre')).toBeTruthy();
    expect(screen.getByText('Catalana · 35–45 min · €€')).toBeTruthy();
    expect(screen.getAllByText('Envío 1,90 €')).toHaveLength(2);
    expect(screen.getByText('Cerrado')).toBeTruthy();
    expect(await screen.findByText('Tu pedido en Can Segre')).toBeTruthy();
    expect(screen.getByText(/^En cocina · llega sobre las \d{1,2}:37$/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Japonesa' }));
    await waitFor(() => expect(screen.queryByText('Can Segre')).toBeNull());
    const queries = calls.filter((c) => c.path === '/v1/comida/restaurants').map((c) => c.query);
    expect(queries).toEqual(['?mode=domicilio', '?mode=domicilio&cuisine=japonesa']);
  });

  test('sin restaurantes lo dice', async () => {
    mockServer({ '/v1/comida/restaurants': [{ restaurants: [] }] });
    await renderRouter(routes(), { initialUrl: '/comida' });
    expect(await screen.findByText('No hay restaurantes así')).toBeTruthy();
  });
});

describe('Carta y plato (COM-04, COM-23)', () => {
  test('el plato enseña sus alérgenos y trazas, y se añade con nota y cantidad', async () => {
    mockServer({ [RESTAURANT_PATH]: [RESTAURANT] });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    await fireEvent.press(await screen.findByText('Fricandó amb moixernons'));
    expect(screen.getByText('Gluten, Sulfitos')).toBeTruthy();
    expect(screen.getByText('Puede contener: Frutos secos.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Nota para la cocina'), ' Sin sal ');
    await fireEvent.press(screen.getByLabelText('Añadir uno de Fricandó amb moixernons'));
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir · 29,00 €' }));
    expect(useCart.getState().lines).toEqual([
      { dishId: FRICANDO.id, quantity: 2, note: 'Sin sal' },
    ]);
    expect(await screen.findByRole('button', { name: 'Ver carrito · 29,00 €' })).toBeTruthy();
    expect(screen.getByText('2 × Fricandó amb moixernons')).toBeTruthy();
  });

  test('un plato sin alérgenos lo dice, y con el restaurante cerrado no se puede pedir', async () => {
    mockServer({ [RESTAURANT_PATH]: [{ ...RESTAURANT, open: false }] });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    await fireEvent.press(await screen.findByText('Escalivada'));
    expect(screen.getByText('Sin alérgenos declarados.')).toBeTruthy();
    expect(screen.getByText('Vegano')).toBeTruthy();
    expect(screen.getByText(/Ahora está cerrado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Añadir ·/ })).toBeNull();
  });
});

describe('Carrito y pago (COM-10, COM-11, COM-24, COM-33)', () => {
  const withCart = () => setLine(CARD.id, { dishId: FRICANDO.id, quantity: 2, note: 'Sin sal' });
  const openCart = async (responses: Record<string, unknown[]> = {}) => {
    const calls = mockServer({
      [RESTAURANT_PATH]: [RESTAURANT],
      '/v1/comida/addresses': twice({ addresses: [HOME] }),
      ...responses,
    });
    await renderRouter(routes(), { initialUrl: '/comida/carrito' });
    await screen.findByText('Fricandó amb moixernons');
    return calls;
  };

  test('vacío invita a elegir restaurante', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/comida/carrito' });
    expect(await screen.findByText('Tu carrito está vacío')).toBeTruthy();
  });

  test('a domicilio pide dirección y paga por la hoja de pago lo mismo que se ve', async () => {
    withCart();
    const calls = await openCart({
      '/v1/comida/orders': [order()],
      [ORDER_PATH]: twice(order()),
    });
    expect(
      screen.getByRole('button', { name: 'Pagar 30,90 €' }).props.accessibilityState,
    ).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Casa' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 30,90 €' }));
    expect(screen.getByText('Cartera de LUMEN')).toBeTruthy();
    expect(screen.getByText('Gratis hasta que lo acepte el restaurante')).toBeTruthy();
    expect(screen.getByText(/no tiene derecho de desistimiento/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar ahora' }));
    await waitFor(() => expect(screen).toHavePathname(`/comida/pedido/${order().id}`));
    expect(calls.find((c) => c.body)?.body).toEqual({
      restaurantId: CARD.id,
      mode: 'domicilio',
      items: [{ dishId: FRICANDO.id, quantity: 2, note: 'Sin sal' }],
      address: HOME.line,
      instructions: HOME.instructions,
      contactless: true,
      expectedTotalCents: 3090,
      idempotencyKey: expect.stringMatching(UUID),
    });
    expect(useCart.getState().lines).toEqual([]);
  });

  test('para recoger no hay envío ni dirección', async () => {
    withCart();
    setMode('recoger');
    const calls = await openCart({ '/v1/comida/orders': [order({ mode: 'recoger' })] });
    expect(screen.queryByLabelText('Dirección de entrega')).toBeNull();
    expect(screen.getByText('Carrer Major 12, Lleida')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar ahora' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toMatchObject({
        mode: 'recoger',
        address: '',
        expectedTotalCents: 2900,
      }),
    );
  });

  test('si la carta ha cambiado o falta saldo, lo dice y reintentar no cambia la clave', async () => {
    withCart();
    setMode('recoger');
    const calls = await openCart({
      '/v1/comida/orders': [
        serverFailure(409, 'CONFLICT'),
        serverFailure(402, 'INSUFFICIENT_FUNDS'),
      ],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    const confirm = () => screen.getByRole('button', { name: 'Pagar ahora' });
    await fireEvent.press(confirm());
    expect(await screen.findByText(/La carta o el horario han cambiado/)).toBeTruthy();
    await fireEvent.press(confirm());
    expect(await screen.findByText(/No tienes saldo suficiente. Recarga/)).toBeTruthy();
    const keys = calls
      .filter((c) => c.body)
      .map((c) => (c.body as { idempotencyKey: string }).idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(useCart.getState().lines).toHaveLength(1);
  });

  test('la cantidad se cambia desde el carrito', async () => {
    withCart();
    await openCart();
    await fireEvent.press(screen.getByLabelText('Quitar uno de Fricandó amb moixernons'));
    expect(await screen.findByRole('button', { name: 'Pagar 16,40 €' })).toBeTruthy();
  });
});

describe('Seguimiento y cancelación (COM-12, COM-38)', () => {
  test('enseña la hora estimada, los pasos y el ticket', async () => {
    mockServer({ [ORDER_PATH]: twice(order({ status: 'en-cocina' })) });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    expect(await screen.findByText('Llega sobre las')).toBeTruthy();
    for (const step of ['Pedido recibido', 'En cocina', 'En camino', 'Entregado']) {
      expect(screen.getByText(step)).toBeTruthy();
    }
    expect(screen.getByText('2 × Fricandó amb moixernons')).toBeTruthy();
    expect(screen.getByText('30,90 €')).toBeTruthy();
  });

  test('cancelar dice cuánto vuelve y cuánto no antes de confirmar', async () => {
    const cooking = order({
      status: 'en-cocina',
      cancellation: { allowed: true, refundCents: 190 },
    });
    const cancelled = order({
      status: 'cancelado',
      refundedCents: 190,
      cancellation: { allowed: false, refundCents: 0 },
    });
    const calls = mockServer({
      [ORDER_PATH]: [cooking, cancelled],
      [`${ORDER_PATH}/cancellation`]: [cancelled],
    });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    expect(screen.getByText(/La cocina ya ha empezado/)).toBeTruthy();
    expect(screen.getByText('1,90 €')).toBeTruthy();
    expect(screen.getByText('29,00 €')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar pedido' }).at(-1)!);
    expect(await screen.findByText('Te hemos devuelto 1,90 € a tu Cartera.')).toBeTruthy();
    expect(calls.some((c) => c.path === `${ORDER_PATH}/cancellation`)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).toBeNull();
  });

  test('cuando ya ha salido no se puede cancelar', async () => {
    const out = order({ status: 'en-camino', cancellation: { allowed: false, refundCents: 0 } });
    mockServer({ [ORDER_PATH]: twice(out) });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    expect(await screen.findByText('El pedido ya no se puede cancelar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).toBeNull();
  });
});

describe('Mis pedidos y direcciones', () => {
  test('separa los pedidos en curso de los anteriores y repite uno', async () => {
    const past = order({
      id: id('004c2'),
      status: 'entregado',
      cancellation: { allowed: false, refundCents: 0 },
    });
    mockServer({
      '/v1/comida/orders': twice({ orders: [order(), past] }),
      [RESTAURANT_PATH]: [RESTAURANT],
    });
    await renderRouter(routes(), { initialUrl: '/comida/pedidos' });
    expect(await screen.findByText('En curso')).toBeTruthy();
    expect(screen.getByText('Anteriores')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Repetir' }));
    await waitFor(() => expect(screen).toHavePathname('/comida/carrito'));
    expect(await screen.findByRole('button', { name: 'Pagar 30,90 €' })).toBeTruthy();
  });

  test('se guarda una dirección con sus instrucciones y se borra', async () => {
    const calls = mockServer({
      '/v1/comida/addresses': [{ addresses: [] }, HOME, { addresses: [HOME] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida/direcciones' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir dirección' }));
    await fireEvent.changeText(screen.getByLabelText('Nombre'), 'Casa');
    await fireEvent.changeText(screen.getByLabelText('Dirección de entrega'), HOME.line);
    await fireEvent.changeText(screen.getByLabelText('Instrucciones de entrega'), 'Timbre 2-1');
    await fireEvent.press(screen.getByRole('switch', { name: 'Entrega sin contacto' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        label: 'Casa',
        line: HOME.line,
        instructions: 'Timbre 2-1',
        contactless: true,
      }),
    );
    await fireEvent.press(await screen.findByLabelText('Borrar la dirección Casa'));
    // Borrar pide confirmación.
    expect(await screen.findByText('Dejará de salir al hacer un pedido.')).toBeTruthy();
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Borrar la dirección Casa' }).at(-1)!,
    );
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/comida/addresses/${HOME.id}`)).toBe(true),
    );
  });
});
