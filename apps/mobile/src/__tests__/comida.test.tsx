import {
  ORDERS_SHOWN,
  type Address,
  type Order,
  type Reservation,
  type Restaurant,
} from '@lumen/contracts';
import { Share } from 'react-native';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  resetCart,
  modeFor,
  priceCart,
  repeatOrder,
  joinGroup,
  setLine,
  setMode,
  useCart,
} from '@/pillars/comida/cartStore';
import { dayFromToday } from '@/pillars/comida/texts';
import { takeChatDraft } from '@/shell/chatDraft';
import { BUSINESS } from '@/testing/businessFixtures';
import { CARD } from '@/testing/comidaFixtures';
import {
  mockServer,
  noAnswer,
  routes,
  serverFailure,
  signedIn,
  TEST_ACCOUNT,
} from '@/testing/router';
import { useSession } from '@/state/session';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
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
  issue: null,
  canReport: false,
  rejected: false,
  courier: null,
  groupId: null,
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
    setLine(CARD.id, { dishId: FRICANDO.id, quantity: 2, note: '', name: 'Plato' });
    setLine(CARD.id, { dishId: id('004bf'), quantity: 1, note: '', name: 'Plato' });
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
    setLine(CARD.id, { dishId: FRICANDO.id, quantity: 2, note: '', name: 'Plato' });
    setLine(id('004a2'), { dishId: id('004b9'), quantity: 1, note: '', name: 'Plato' });
    expect(useCart.getState()).toMatchObject({
      restaurantId: id('004a2'),
      lines: [{ quantity: 1 }],
    });
    setLine(id('004a2'), { dishId: id('004b9'), quantity: 0, note: '', name: 'Plato' });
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
      lines: [{ dishId: FRICANDO.id, quantity: 2, note: 'Sin sal', name: FRICANDO.name }],
      gone: ['Plato retirado'],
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
    expect(screen.getByText('Cerrado · abre a las 13:00')).toBeTruthy();
    expect(await screen.findByText('Tu pedido en Can Segre')).toBeTruthy();
    expect(screen.getByText(/^En cocina · llega sobre las \d{1,2}:37$/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Japonesa' }));
    await waitFor(() => expect(screen.queryByText('Can Segre')).toBeNull());
    const queries = calls.filter((c) => c.path === '/v1/comida/restaurants').map((c) => c.query);
    expect(queries).toEqual(['?mode=domicilio', '?mode=domicilio&cuisine=japonesa']);
  });

  test.each([
    ['no cierra nunca', { opensAt: '00:00', closesAt: '00:00' }, 'Abierto 24 horas'],
    [
      'ha dejado de aceptar pedidos',
      { open: false, opensAt: undefined },
      'Ahora no acepta pedidos',
    ],
  ])('la ficha dice que el local %s', async (_what, change, label) => {
    mockServer({ [RESTAURANT_PATH]: [{ ...RESTAURANT, ...change }] });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    expect(await screen.findByText(label)).toBeTruthy();
  });

  test('si falla la carga de un filtro no quedan los locales de antes (R3A-01)', async () => {
    mockServer({
      '/v1/comida/restaurants': [{ restaurants: [CARD] }, noAnswer()],
      '/v1/comida/orders': twice({ orders: [] }),
    });
    await renderRouter(routes(), { initialUrl: '/comida' });
    expect(await screen.findByText('Can Segre')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sin gluten' }));
    expect(screen.queryByText('Can Segre')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.getByLabelText('Buscar restaurante o plato')).toBeTruthy();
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
      { dishId: FRICANDO.id, quantity: 2, note: 'Sin sal', name: FRICANDO.name },
    ]);
    expect(await screen.findByRole('button', { name: 'Ver carrito · 29,00 €' })).toBeTruthy();
    expect(screen.getByText('2 × Fricandó amb moixernons')).toBeTruthy();
  });

  test('un plato sin alérgenos lo dice, y con el restaurante cerrado no se puede pedir', async () => {
    mockServer({ [RESTAURANT_PATH]: [{ ...RESTAURANT, open: false }] });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    await fireEvent.press(await screen.findByText('Escalivada'));
    expect(
      screen.getByText('El restaurante dice que no lleva ninguno de los 14 alérgenos.'),
    ).toBeTruthy();
    expect(screen.getByText('Vegano')).toBeTruthy();
    expect(
      screen.getByText('Cerrado · abre a las 13:00. Puedes ver la carta, pero no pedir.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Añadir ·/ })).toBeNull();
  });
});

describe('Carrito y pago (COM-10, COM-11, COM-24, COM-33)', () => {
  const withCart = () =>
    setLine(CARD.id, { dishId: FRICANDO.id, quantity: 2, note: 'Sin sal', name: 'Plato' });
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
      [`${RESTAURANT_PATH}/business`]: [{ business: BUSINESS }],
    });
    // Quién cobra se lee antes de pagar (NUC-06).
    expect(await screen.findByText(/^Vende Casa Marta, SL, con NIF B12345674/)).toBeTruthy();
    // La única dirección guardada ya viene puesta, y los alérgenos se leen antes de pagar.
    expect(await screen.findByDisplayValue(HOME.line)).toBeTruthy();
    expect(
      screen.getByText('Contiene: Gluten, Sulfitos. Puede contener: Frutos secos.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 30,90 €' }));
    expect(screen.getByText('Cuenta de Banco')).toBeTruthy();
    expect(
      screen.getByText(/^Gratis los primeros \d+ minutos\. Después solo se devuelve el envío\.$/),
    ).toBeTruthy();
    expect(screen.getByText(/no tiene derecho de desistimiento/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar ahora' }));
    await waitFor(() => expect(screen).toHavePathname(`/comida/pedido/${order().id}`));
    expect(calls.find((c) => c.body)?.body).toEqual({
      restaurantId: CARD.id,
      mode: 'domicilio',
      items: [
        {
          dishId: FRICANDO.id,
          quantity: 2,
          note: 'Sin sal',
          seen: {
            name: FRICANDO.name,
            allergens: FRICANDO.allergens,
            traces: FRICANDO.traces,
            diets: FRICANDO.diets,
          },
        },
      ],
      address: HOME.line,
      instructions: HOME.instructions,
      contactless: true,
      expectedTotalCents: 3090,
      idempotencyKey: expect.stringMatching(UUID),
    });
    expect(useCart.getState().lines).toEqual([]);
  });

  test('una parte de un pedido de grupo va a la dirección del grupo y no paga otra vez el envío', async () => {
    withCart();
    const group = {
      id: '01900000-0000-7000-8000-0000000005a1',
      restaurantId: CARD.id,
      restaurantName: CARD.name,
      mode: 'domicilio',
      address: 'Plaça Sant Joan 3',
      open: true,
      host: false,
      feePending: false,
      parts: [],
    };
    joinGroup(group);
    const calls = await openCart({
      [`/v1/comida/groups/${group.id}`]: [group],
      '/v1/comida/orders': [order({ groupId: group.id })],
    });
    expect(await screen.findByText('Esta parte va a un pedido de grupo')).toBeTruthy();
    expect(screen.getByText('Plaça Sant Joan 3')).toBeTruthy();
    expect(screen.queryByLabelText('Dirección de entrega')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar ahora' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/comida/orders')?.body).toMatchObject({
        groupId: group.id,
        address: 'Plaça Sant Joan 3',
        expectedTotalCents: 2900,
      }),
    );
    expect(useCart.getState().groupId).toBeNull();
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

  type Sent = { idempotencyKey: string; expectedTotalCents: number };
  const sentIn = (calls: { path: string; body: unknown }[]) =>
    calls.filter((c) => c.path === '/v1/comida/orders').map((c) => c.body as Sent);
  const confirm = () => screen.getByRole('button', { name: 'Pagar ahora' });

  test('si la carta ha cambiado enseña el total de ahora, y pagar es otro pedido (R8A-04)', async () => {
    withCart();
    setMode('recoger');
    const dearer = {
      ...RESTAURANT,
      sections: RESTAURANT.sections.map((section) => ({
        ...section,
        dishes: section.dishes.map((dish) => ({ ...dish, priceCents: dish.priceCents + 100 })),
      })),
    };
    const calls = await openCart({
      [RESTAURANT_PATH]: [RESTAURANT, dearer],
      '/v1/comida/orders': [
        serverFailure(409, 'CONFLICT'),
        serverFailure(403, 'FORBIDDEN'),
        serverFailure(402, 'INSUFFICIENT_FUNDS'),
      ],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText(/La carta o el horario han cambiado/)).toBeTruthy();
    expect(screen.getAllByText(/^31,00\s€$/).length).toBeGreaterThan(0);
    await fireEvent.press(confirm());
    expect(await screen.findByText(/Ahora no puedes pagar con tu cuenta/)).toBeTruthy();
    await fireEvent.press(confirm());
    expect(await screen.findByText(/No tienes saldo suficiente. Recarga/)).toBeTruthy();
    const [first, second] = sentIn(calls);
    expect(second).toMatchObject({ expectedTotalCents: 3100 });
    expect(second!.idempotencyKey).not.toBe(first!.idempotencyKey);
    expect(useCart.getState().lines).toHaveLength(1);
  });

  /** Paga 29,00 € para recoger, se corta la respuesta y sale del carrito. Devuelve lo que mandó. */
  const payWithoutAnswer = async () => {
    withCart();
    setMode('recoger');
    const first = await openCart({ '/v1/comida/orders': [noAnswer()] });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText(/no se hará dos veces/)).toBeTruthy();
    await screen.unmount();
    return sentIn(first)[0]!;
  };

  test('tras un corte, salir del carrito y volver a pagar no pide dos veces (R8A-01)', async () => {
    const { idempotencyKey } = await payWithoutAnswer();
    const again = await openCart({
      '/v1/comida/orders': [order({ mode: 'recoger' })],
      [ORDER_PATH]: twice(order()),
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(confirm());
    await waitFor(() => expect(screen).toHavePathname(`/comida/pedido/${order().id}`));
    expect(sentIn(again)[0]!.idempotencyKey).toBe(idempotencyKey);
  });

  test('si lo que se devuelve ya está en marcha, es el de antes; lo añadido después se queda (R2A-06, R2A-08)', async () => {
    await payWithoutAnswer();
    await openCart({
      '/v1/comida/orders': [order({ mode: 'recoger', status: 'en-cocina' })],
      [RESTAURANT_PATH]: twice(RESTAURANT),
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText('Tu compra anterior sí se hizo')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver el carrito' })).toBeNull();
    await act(() =>
      setLine(CARD.id, { dishId: FRICANDO.id, quantity: 1, note: '', name: 'Plato' }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Ver el carrito' }));
    expect(await screen.findByRole('button', { name: 'Pagar 14,50 €' })).toBeTruthy();
  });

  test('si aquella compra llegó y el carrito ha cambiado, no se paga otra: se enseña (R9B-01)', async () => {
    const { idempotencyKey } = await payWithoutAnswer();
    const again = await openCart({
      [`/v1/comida/purchases/${idempotencyKey}`]: [{ orderIds: [order().id] }],
      [`/v1/comida/orders/${order().id}`]: [order()],
    });
    await fireEvent.press(screen.getByLabelText('Quitar uno de Fricandó amb moixernons'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Pagar 14,50 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText('Tu compra anterior sí se hizo')).toBeTruthy();
    expect(sentIn(again)).toEqual([]);
    expect(useCart.getState().lines).toEqual([]);
  });

  test.each([
    [
      'y aquella compra llegó, se enseña',
      [{ orderIds: [order().id] }],
      /Tu compra anterior sí se hizo/,
    ],
    ['y no se hizo, se dice que no se ha cobrado', [{ orderIds: [] }], /No se ha cobrado nada/],
    ['y no se puede saber, no se dice que no', [noAnswer()], /no se hará dos veces/],
  ])('si al repetir está todo en pausa %s (R8A-02)', async (_what, placed, message) => {
    const { idempotencyKey } = await payWithoutAnswer();
    await openCart({
      '/v1/comida/orders': [serverFailure(404, 'PILLAR_DISABLED')],
      [`/v1/comida/purchases/${idempotencyKey}`]: placed,
      [`/v1/comida/orders/${order().id}`]: [order()],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText(message)).toBeTruthy();
  });

  test('si aquella compra aún se está cobrando, no se paga otra (R10A-04)', async () => {
    const { idempotencyKey } = await payWithoutAnswer();
    const again = await openCart({
      [`/v1/comida/purchases/${idempotencyKey}`]: [serverFailure(409, 'CONFLICT')],
    });
    await fireEvent.press(screen.getByLabelText('Quitar uno de Fricandó amb moixernons'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Pagar 14,50 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText(/no se hará dos veces/)).toBeTruthy();
    expect(sentIn(again)).toEqual([]);
  });

  test.each([
    ['falta la cuenta de Banco, se ofrece abrirla', null, /Para pagar necesitas tu cuenta/],
    [
      'es el restaurante el que ya no está, se dice que ha cambiado',
      {
        iban: 'ES1299990001001234564417',
        balanceCents: 5000,
        weekDeltaCents: 0,
        openedAt: '2026-12-01T10:00:00.000Z',
      },
      /La carta o el horario han cambiado/,
    ],
  ])('si al pagar %s (R10B-02)', async (_what, account, message) => {
    withCart();
    setMode('recoger');
    await openCart({
      [RESTAURANT_PATH]: twice(RESTAURANT),
      '/v1/comida/orders': [serverFailure(404, 'NOT_FOUND')],
      '/v1/banco/account': [{ verified: true, sandbox: true, account }],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 29,00 €' }));
    await fireEvent.press(confirm());
    expect(await screen.findByText(message)).toBeTruthy();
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

  test('el ticket se comparte como texto, con lo pedido y el total (COM-36)', async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    mockServer({ [ORDER_PATH]: [order({ status: 'entregado' })] });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir ticket' }));
    const message = share.mock.calls[0]?.[0] as { message: string };
    expect(message.message).toContain(`Ticket · ${order().restaurantName}`);
    expect(message.message).toContain('2 × Fricandó amb moixernons');
    expect(message.message).toMatch(/Total: 30,90\s€/);
    expect(message.message).toMatch(/Cancelación: .*2 min/);
    expect(message.message).toContain('hasta 24 horas después de recibirlo');
    expect(message.message).toContain('No es una factura');
    share.mockRestore();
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
    expect(await screen.findByText('Te devolvemos 1,90 € a tu cuenta de Banco.')).toBeTruthy();
    expect(calls.some((c) => c.path === `${ORDER_PATH}/cancellation`)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).toBeNull();
  });

  test('mientras se cancela no se puede «mantener» el pedido (R3A-04)', async () => {
    const answer = mockServer({ [ORDER_PATH]: [order()] });
    const fetch = global.fetch;
    // La cancelación sale y no acaba de contestar.
    global.fetch = ((url: string, init?: RequestInit) =>
      url.endsWith('/cancellation')
        ? new Promise(() => undefined)
        : fetch(url, init)) as typeof fetch;
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar pedido' }).at(-1)!);
    const keep = screen.getByRole('button', { name: 'Mantener pedido' });
    expect(keep.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(keep);
    expect(screen.getByText('¿Cancelar el pedido?')).toBeTruthy();
    expect(answer.filter((c) => c.path === ORDER_PATH)).toHaveLength(1);
  });

  test('si la cocina empieza con la hoja abierta, se dice lo que vuelve ahora (R2A-01)', async () => {
    const cooking = order({
      status: 'en-cocina',
      cancellation: { allowed: true, refundCents: 190 },
    });
    const calls = mockServer({
      [ORDER_PATH]: [order(), cooking, cooking],
      [`${ORDER_PATH}/cancellation`]: [serverFailure(409, 'CONFLICT'), cooking],
    });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    const confirm = () =>
      fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar pedido' }).at(-1)!);
    await confirm();
    expect(await screen.findByText(/ahora te devolvemos 1,90\s€/)).toBeTruthy();
    await confirm();
    await waitFor(() =>
      expect(calls.filter((c) => c.body).map((c) => c.body)).toEqual([
        { expectedRefundCents: 3090 },
        { expectedRefundCents: 190 },
      ]),
    );
  });

  test('para recoger, el problema es que no se lo han dado, y se ven los alérgenos', async () => {
    const [item] = order().items;
    const picked = order({
      status: 'entregado',
      mode: 'recoger',
      canReport: true,
      items: [{ ...item!, allergens: ['gluten'], traces: ['soja'] }],
    });
    mockServer({ [ORDER_PATH]: twice(picked) });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${picked.id}` });
    expect(await screen.findByText('Contiene: Gluten. Puede contener: Soja.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Tengo un problema con el pedido' }));
    expect(await screen.findByRole('button', { name: 'No me lo han dado' })).toBeTruthy();
  });

  test('cuando ya ha salido no se puede cancelar', async () => {
    const out = order({
      status: 'en-camino',
      cancellation: { allowed: false, refundCents: 0 },
      courier: { progress: 0.4 },
    });
    mockServer({ [ORDER_PATH]: twice(out) });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${order().id}` });
    expect(await screen.findByText('El pedido ya no se puede cancelar.')).toBeTruthy();
    // En camino se ve por dónde va el reparto (COM-34).
    expect(screen.getByRole('progressbar', { name: /El reparto llega en/ }).props).toMatchObject({
      accessibilityValue: { now: 40 },
    });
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
      [RESTAURANT_PATH]: twice(RESTAURANT),
    });
    await renderRouter(routes(), { initialUrl: '/comida/pedidos' });
    expect(await screen.findByText('En curso')).toBeTruthy();
    expect(screen.getByText('Anteriores')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Repetir, / }));
    await waitFor(() => expect(screen).toHavePathname('/comida/carrito'));
    expect(await screen.findByRole('button', { name: 'Pagar 30,90 €' })).toBeTruthy();
  });

  test('con más de una página, «Ver más» trae los anteriores (R3B-11)', async () => {
    const past = (i: number, name: string) =>
      order({
        id: `01900000-0000-7000-8000-${String(900 - i).padStart(12, '0')}`,
        status: 'entregado',
        restaurantName: name,
        cancellation: { allowed: false, refundCents: 0 },
      });
    const page = Array.from({ length: ORDERS_SHOWN }, (_, i) => past(i, 'Can Segre'));
    const calls = mockServer({
      '/v1/comida/orders': [{ orders: page }, { orders: [past(80, 'Nori Sushi')] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida/pedidos' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Ver más' }));
    expect(await screen.findByText('Nori Sushi')).toBeTruthy();
    expect(calls.at(-1)?.query).toBe(`?before=${page.at(-1)!.id}`);
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
  });

  test('repetir con algo en el carrito pregunta antes de sustituirlo', async () => {
    setLine(CARD.id, { dishId: ESCALIVADA.id, quantity: 1, note: '', name: ESCALIVADA.name });
    const past = order({ status: 'entregado', cancellation: { allowed: false, refundCents: 0 } });
    mockServer({
      '/v1/comida/orders': twice({ orders: [past] }),
      [RESTAURANT_PATH]: twice(RESTAURANT),
    });
    await renderRouter(routes(), { initialUrl: '/comida/pedidos' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Repetir, / }));
    expect(await screen.findByText(/Al repetir este pedido se quitan/)).toBeTruthy();
    expect(useCart.getState().lines[0]?.dishId).toBe(ESCALIVADA.id);
    await fireEvent.press(screen.getByRole('button', { name: 'Sustituir el carrito' }));
    await waitFor(() => expect(screen).toHavePathname('/comida/carrito'));
    expect(useCart.getState().lines[0]?.dishId).toBe(FRICANDO.id);
  });

  test('repetir de un local que ya no está lo dice y no toca el carrito (R4B-04)', async () => {
    setLine(CARD.id, { dishId: ESCALIVADA.id, quantity: 1, note: '', name: ESCALIVADA.name });
    const past = order({ status: 'entregado', cancellation: { allowed: false, refundCents: 0 } });
    mockServer({
      '/v1/comida/orders': [{ orders: [past] }],
      [RESTAURANT_PATH]: [serverFailure(404, 'NOT_FOUND')],
    });
    await renderRouter(routes(), { initialUrl: '/comida/pedidos' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Repetir, / }));
    expect(await screen.findByText('Ya no está disponible')).toBeTruthy();
    expect(screen).toHavePathname('/comida/pedidos');
    expect(useCart.getState().lines[0]?.dishId).toBe(ESCALIVADA.id);
  });

  test('para recoger, la dirección se ve aunque el local ya no se enseñe (R4B-02)', async () => {
    const paid = order({ mode: 'recoger', venueAddress: 'Carrer Nou 8' });
    mockServer({
      [ORDER_PATH]: [paid],
      [RESTAURANT_PATH]: [serverFailure(404, 'NOT_FOUND')],
    });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${paid.id}` });
    expect(await screen.findByText('Carrer Nou 8')).toBeTruthy();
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

describe('Favoritos, reseñas e incidencias (COM-06, COM-07, COM-26)', () => {
  test('la ficha enseña la valoración y guarda el restaurante en favoritos', async () => {
    const calls = mockServer({
      [RESTAURANT_PATH]: [RESTAURANT, { ...RESTAURANT, favorite: true }],
      [`${RESTAURANT_PATH}/favorite`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    expect(
      await screen.findByRole('button', { name: '4,5 de 5 estrellas, 12 reseñas' }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar en favoritos' }));
    expect(await screen.findByRole('button', { name: 'Quitar de favoritos' })).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/favorite'))).toBe(true);
  });

  test('desde la ficha se ven las fotos que la etiquetan en Social y se comparte con su etiqueta (SOC-21, SOC-23)', async () => {
    const calls = mockServer({
      [RESTAURANT_PATH]: [RESTAURANT],
      '/v1/social/lumen-tagged': [{ posts: [], next: null }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    expect(await screen.findByRole('button', { name: 'Compartir en Social' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Fotos en Social' }));
    expect(await screen.findByText(/Etiqueta este sitio al publicar/)).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/social/lumen-tagged')?.query).toBe(
      `?kind=restaurante&id=${CARD.id}`,
    );
  });

  test('«Guardados» enseña solo mis favoritos', async () => {
    const calls = mockServer({
      '/v1/comida/restaurants': [{ restaurants: [CARD] }],
      '/v1/comida/favorites': [{ restaurants: [] }],
      '/v1/comida/orders': [{ orders: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Guardados' }));
    expect(await screen.findByText('Aún no has guardado ninguno')).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/comida/favorites')).toBe(true);
  });

  test('quien ha comido allí escribe su reseña; las reseñas no llevan nombre', async () => {
    const other = { id: id('004e1'), stars: 4, text: 'Buen arroz.', mine: false, from: 'reserva' };
    const mine = { id: id('004e2'), stars: 5, text: '', mine: true };
    const at = { updatedAt: '2026-12-20T12:00:00.000Z', reply: null };
    const path = `${RESTAURANT_PATH}/reviews`;
    const calls = mockServer({
      [path]: [
        { rating: { average: 4, count: 1 }, reviews: [{ ...other, ...at }], canReview: true },
        {
          rating: { average: 4.5, count: 2 },
          reviews: [
            { ...mine, ...at },
            { ...other, ...at },
          ],
          canReview: true,
        },
      ],
      [`${RESTAURANT_PATH}/review`]: [{ rating: null, reviews: [], canReview: true }],
      [`/v1/comida/reviews/${other.id}/report`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/resenas/${CARD.id}` });
    expect(await screen.findByText('Buen arroz.')).toBeTruthy();
    expect(screen.getByText(/^Reservó mesa por LUMEN · /)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Escribir reseña' }));
    await fireEvent.press(await screen.findByRole('button', { name: '5 estrellas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar valoración' }));
    expect(await screen.findByText('4,5 · 2 reseñas')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cambiar mi reseña' })).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/review'))?.body).toEqual({ stars: 5, text: '' });
    // Solo se denuncia la de otra persona, y va por su id porque no lleva nombre (MED-07).
    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar reseña' }));
    await fireEvent.press(screen.getByText('Acoso'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText(/Gracias/)).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ body: { reason: 'harassment' } });
  });

  test('la respuesta del restaurante se denuncia aparte de la reseña (R4A-03)', async () => {
    const answered = {
      ...{ id: id('004e3'), stars: 1, text: 'Frío.', mine: true },
      ...{ updatedAt: '2026-12-20T12:00:00.000Z' },
      reply: 'Mentirosa.',
    };
    const calls = mockServer({
      [`${RESTAURANT_PATH}/reviews`]: [
        { rating: { average: 1, count: 1 }, reviews: [answered], canReview: true },
      ],
      [`/v1/comida/reviews/${answered.id}/reply/report`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/resenas/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar respuesta' }));
    await fireEvent.press(screen.getByText('Acoso'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText(/Gracias/)).toBeTruthy();
    expect(calls.at(-1)?.path).toContain('/reply/report');
  });

  test('sin haber comido allí no hay botón de reseña y se explica por qué', async () => {
    mockServer({
      [`${RESTAURANT_PATH}/reviews`]: [{ rating: null, reviews: [], canReview: false }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/resenas/${CARD.id}` });
    expect(await screen.findByText('Todavía no hay reseñas')).toBeTruthy();
    expect(screen.getByText(/Solo escribe quien ha recibido un pedido/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Escribir reseña' })).toBeNull();
  });

  test('reclamar un pedido entregado dice cuánto se devuelve antes de enviar', async () => {
    const delivered = order({
      status: 'entregado',
      canReport: true,
      cancellation: { allowed: false, refundCents: 0 },
    });
    const issue = { reason: 'falta-algo', refundCents: 2900, createdAt: delivered.createdAt };
    const calls = mockServer({
      [ORDER_PATH]: [delivered, { ...delivered, canReport: false, issue }],
      [`${ORDER_PATH}/issue`]: [delivered],
    });
    await renderRouter(routes(), { initialUrl: `/comida/pedido/${delivered.id}` });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Tengo un problema con el pedido' }),
    );
    // Sin nada marcado no se habla de dinero.
    expect(screen.queryByText(/0,00/)).toBeNull();
    await fireEvent.press(
      await screen.findByRole('button', { name: '2 × Fricandó amb moixernons' }),
    );
    expect(
      screen.getByText(/^Pides que te devuelvan 29,00\s€\. Lo revisa el restaurante/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar incidencia' }));
    expect(
      await screen.findAllByText(/^Incidencia: Falta algo\. Te devolvemos 29,00\s€\.$/),
    ).toBeTruthy();
    // Arriba, con el estado, y donde estaba el botón (R2A-07).
    expect(screen.getAllByText(/^Incidencia: Falta algo/)).toHaveLength(2);
    expect(calls.find((c) => c.path.endsWith('/issue'))?.body).toEqual({
      reason: 'falta-algo',
      items: [0],
      text: '',
    });
  });
});

describe('Reservas de mesa (COM-18, COM-31, COM-32)', () => {
  const RESERVATION: Reservation = {
    id: id('004f1'),
    restaurantId: CARD.id,
    restaurantName: CARD.name,
    address: 'Carrer Major 12, Lleida',
    status: 'confirmada',
    discountPercent: 15,
    date: dayFromToday(1),
    time: '21:00',
    partySize: 2,
    occasion: 'cita',
    notes: 'Mesa tranquila',
  };
  const SLOTS = {
    slots: [
      { time: '20:30', free: false },
      { time: '21:00', free: true },
      { time: '21:30', free: true },
    ],
    discountPercent: 15,
  };

  test('se elige gente, día y una hora libre, y la reserva queda en «Reservas»', async () => {
    const calls = mockServer({
      [`${RESTAURANT_PATH}/availability`]: [SLOTS, SLOTS, SLOTS],
      '/v1/comida/reservations': [RESERVATION, { reservations: [RESERVATION] }],
      '/v1/comida/waitlist': [{ entries: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/reservar/${CARD.id}` });
    expect(await screen.findByRole('button', { name: '21:00' })).toBeTruthy();
    // La hora ocupada no se ofrece, y sin hora no hay reserva.
    expect(screen.queryByRole('button', { name: '20:30' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Elige una hora' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: '4 personas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mañana' }));
    await fireEvent.press(await screen.findByRole('button', { name: '21:30' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cita' }));
    await fireEvent.changeText(
      screen.getByLabelText('Notas para el restaurante'),
      'Mesa tranquila',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Reservar' }));
    expect(await screen.findByText('Próximas')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      restaurantId: CARD.id,
      date: dayFromToday(1),
      time: '21:30',
      partySize: 4,
      occasion: 'cita',
      notes: 'Mesa tranquila',
    });
    expect(calls.filter((c) => c.path.endsWith('/availability')).at(-1)?.query).toBe(
      `?date=${dayFromToday(1)}&party=4`,
    );
  });

  test('si el local no admite más reservas ese día, se dice (R2B-08)', async () => {
    mockServer({
      [`${RESTAURANT_PATH}/availability`]: [SLOTS],
      '/v1/comida/reservations': [serverFailure(409, 'CONFLICT')],
      '/v1/comida/waitlist': [{ entries: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/reservar/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: '21:00' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reservar' }));
    expect(
      await screen.findByText('Este restaurante no admite más reservas tuyas para ese día.'),
    ).toBeTruthy();
  });

  test('si no cargan las horas de otros comensales, no se ofrecen las de antes (R3A-02)', async () => {
    mockServer({ [`${RESTAURANT_PATH}/availability`]: [SLOTS, noAnswer()] });
    await renderRouter(routes(), { initialUrl: `/comida/reservar/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: '21:00' }));
    await fireEvent.press(screen.getByRole('button', { name: '8 personas' }));
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '21:00' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reservar' })).toBeNull();
  });

  test('una mesa de siete o más pide antes verificar la identidad (COM-18)', async () => {
    const times = [SLOTS, SLOTS, SLOTS, SLOTS];
    mockServer({
      [`${RESTAURANT_PATH}/availability`]: times,
      '/v1/comida/waitlist': [{ entries: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/reservar/${CARD.id}?personas=6` });
    expect(await screen.findByRole('button', { name: 'Elige una hora' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '7 personas' }));
    expect(await screen.findByText(/Desde 7 personas/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Verificar' }));
    await waitFor(() => expect(screen).toHavePathname('/verificacion'));
  });

  test('una reserva por venir se puede cancelar tras confirmarlo', async () => {
    const path = `/v1/comida/reservations/${RESERVATION.id}/cancellation`;
    const calls = mockServer({
      '/v1/comida/reservations': [
        { reservations: [RESERVATION] },
        { reservations: [{ ...RESERVATION, status: 'cancelada' }] },
      ],
      [path]: [{ ...RESERVATION, status: 'cancelada' }],
      '/v1/comida/waitlist': [{ entries: [] }, { entries: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida/reservas' });
    expect(await screen.findByText('Mañana · 21:00 · 2 personas')).toBeTruthy();
    expect(screen.getByText('Mesa tranquila')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Cancelar la reserva en Can Segre, Mañana, 21:00' }),
    );
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar la reserva' }).at(-1)!);
    expect(await screen.findByText('Cancelada')).toBeTruthy();
    expect(calls.some((c) => c.path === path)).toBe(true);
    expect(screen.queryByRole('button', { name: /^Cambiar la reserva en Can Segre/ })).toBeNull();
  });

  test('sin reservas lo dice', async () => {
    mockServer({
      '/v1/comida/reservations': [{ reservations: [] }],
      '/v1/comida/waitlist': [{ entries: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida/reservas' });
    expect(await screen.findByText('No tienes reservas')).toBeTruthy();
  });

  const WAITING = {
    id: id('004f9'),
    restaurantId: CARD.id,
    restaurantName: CARD.name,
    date: dayFromToday(0),
    time: '20:30',
    partySize: 2,
    free: true,
  };

  test('una hora llena se puede esperar (COM-31)', async () => {
    const calls = mockServer({
      [`${RESTAURANT_PATH}/availability`]: [SLOTS],
      '/v1/comida/waitlist': [
        { entries: [] },
        { entries: [{ ...WAITING, free: false }] },
        { entries: [{ ...WAITING, free: false }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/comida/reservar/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Esperar sitio a las 20:30' }));
    expect(await screen.findByText(/Te has apuntado/)).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      restaurantId: CARD.id,
      date: dayFromToday(0),
      time: '20:30',
      partySize: 2,
    });
  });

  test('desde una espera con sitio, el formulario se abre en su día, su hora y sus comensales', async () => {
    const calls = mockServer({ [`${RESTAURANT_PATH}/availability`]: [SLOTS] });
    const tomorrow = dayFromToday(1);
    await renderRouter(routes(), {
      initialUrl: `/comida/reservar/${CARD.id}?dia=${tomorrow}&hora=21:30&personas=4`,
    });
    const chosen = await screen.findByRole('button', { name: '21:30' });
    expect(chosen.props.accessibilityState.selected).toBe(true);
    expect(calls[0]?.query).toBe(`?date=${tomorrow}&party=4`);
  });

  test('«Reservas» avisa cuando queda sitio en una hora que esperabas y deja salir de la lista', async () => {
    mockServer({
      '/v1/comida/waitlist': [{ entries: [WAITING] }, { entries: [] }],
      [`/v1/comida/waitlist/${WAITING.id}`]: [null],
      '/v1/comida/reservations': [{ reservations: [] }, { reservations: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida/reservas' });
    expect(await screen.findByText('Hay sitio')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reservar en Can Segre, Hoy, 20:30' })).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Dejar de esperar en Can Segre, Hoy, 20:30' }),
    );
    expect(await screen.findByText('No tienes reservas')).toBeTruthy();
  });
});

describe('Listas de restaurantes (COM-07)', () => {
  const LIST = {
    id: id('004d1'),
    name: 'Para cenar',
    shared: false,
    restaurantIds: [] as string[],
  };
  const DETAIL = { id: LIST.id, name: LIST.name, shared: false, mine: true, restaurants: [CARD] };
  const LIST_PATH = `/v1/comida/lists/${LIST.id}`;

  test('se crea una lista y aparece con sus locales', async () => {
    const calls = mockServer({
      '/v1/comida/lists': [{ lists: [] }, { lists: [LIST] }, { lists: [LIST] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida/listas' });
    expect(await screen.findByText('Aún no tienes listas')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Nombre de la lista'), ' Para cenar ');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear lista' }));
    expect(await screen.findByText('Para cenar')).toBeTruthy();
    expect(screen.getByText('0 locales')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ name: 'Para cenar' });
  });

  test('la lista propia se comparte con enlace; la de otra persona solo se mira', async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const calls = mockServer({
      [LIST_PATH]: [DETAIL, { ...DETAIL, shared: true }],
      [`${LIST_PATH}/sharing`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/lista/${LIST.id}` });
    expect(await screen.findByText(CARD.name)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enviar enlace' })).toBeNull();
    await fireEvent.press(screen.getByRole('switch', { name: 'Compartir con enlace' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Enviar enlace' }));
    expect(calls.find((c) => c.path.endsWith('/sharing'))?.body).toEqual({ shared: true });
    expect(share).toHaveBeenCalledWith({
      message: `Mira mi lista «Para cenar» en LUMEN: https://lumen.app/comida/lista/${LIST.id}`,
    });
    share.mockRestore();
  });

  test.each([
    ['ajena', { ...DETAIL, mine: false, shared: true }, 'Can Segre'],
    ['que ya no existe', serverFailure(404, 'NOT_FOUND'), 'Esta lista no está disponible'],
  ])('una lista %s no ofrece compartir ni borrar', async (_case, response, text) => {
    mockServer({ [LIST_PATH]: [response] });
    await renderRouter(routes(), { initialUrl: `/comida/lista/${LIST.id}` });
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Compartir con enlace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Borrar lista' })).toBeNull();
  });

  test('desde la ficha de un restaurante se guarda en una lista', async () => {
    const calls = mockServer({
      [RESTAURANT_PATH]: [RESTAURANT],
      '/v1/comida/lists': [{ lists: [LIST] }, { lists: [{ ...LIST, restaurantIds: [CARD.id] }] }],
      [`${LIST_PATH}/restaurants/${CARD.id}`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Guardar en una lista' }));
    const box = await screen.findByRole('button', { name: 'Para cenar' });
    expect(box.props.accessibilityValue.text).toBe('sin marcar');
    await fireEvent.press(box);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Para cenar' }).props.accessibilityValue.text).toBe(
        'marcada',
      ),
    );
    expect(calls.some((c) => c.path === `${LIST_PATH}/restaurants/${CARD.id}`)).toBe(true);
  });
});

describe('Mi restaurante (COM-28, EMP-03, EMP-05, TRA-29)', () => {
  const OWNED = {
    id: CARD.id,
    name: 'Casa Marta',
    open: true,
    rating: null,
    bookingDiscountPercent: 0,
    opensAt: '12:00',
    closesAt: '23:30',
  };
  const OWNER = '/v1/comida/owner';
  const DISH = { ...FRICANDO, section: 'Platos', available: true };
  const PANEL = {
    restaurant: OWNED,
    details: { description: 'Cocina de casa', seats: 0 },
    missing: ['aforo'],
    ordersToday: 1,
    salesTodayCents: 2400,
    orders: [
      {
        id: id('004f1'),
        status: 'en-cocina',
        mode: 'recoger',
        items: [{ name: 'Fricandó', quantity: 2, note: 'Poco hecho' }],
        subtotalCents: 2400,
        canReject: true,
        groupId: null,
        createdAt: '2026-12-21T20:00:00.000Z',
      },
    ],
    reservations: [
      {
        id: id('004f2'),
        date: '2027-01-10',
        time: '21:00',
        partySize: 4,
        occasion: 'cumpleanos',
        notes: 'Una persona celíaca',
      },
    ],
    bookingDays: [{ date: '2027-01-10', tables: 1, people: 4 }],
    dishes: [DISH],
  };
  const MENU_URL = `/comida/carta/${CARD.id}`;

  test('desde la portada se llega a «Mis restaurantes», vacío invita a abrir uno', async () => {
    mockServer({
      '/v1/comida/restaurants': [{ restaurants: [CARD] }],
      '/v1/comida/orders': [{ orders: [] }],
      [`${OWNER}/restaurants`]: [{ restaurants: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida' });
    await fireEvent.press(await screen.findByRole('button', { name: /¿Tienes un restaurante\?/ }));
    expect(await screen.findByText('Aún no gestionas ningún restaurante')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir un restaurante' })).toBeTruthy();
  });

  test('sin la identidad verificada se dice antes de rellenar nada (R7-03)', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/comida/abrir' });
    expect(await screen.findByRole('button', { name: 'Verificar' })).toBeTruthy();
    expect(screen.queryByLabelText('Nombre del restaurante')).toBeNull();
  });

  test('abrir un restaurante manda los datos en céntimos, y si el servidor no lo ve verificado lo explica', async () => {
    useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
    const calls = mockServer({
      [`${OWNER}/restaurants`]: [serverFailure(403, 'FORBIDDEN'), OWNED],
    });
    await renderRouter(routes(), { initialUrl: '/comida/abrir' });
    await fireEvent.changeText(
      await screen.findByLabelText('Nombre del restaurante'),
      'Casa Marta',
    );
    await fireEvent.changeText(screen.getByLabelText('Dirección'), 'Carrer de Baix 3');
    await fireEvent.press(screen.getByRole('switch', { name: 'A domicilio' }));
    await fireEvent.changeText(screen.getByLabelText('Precio del envío (€)'), '1,50');
    // Sin decir quién vende no se abre (NUC-06).
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    for (const [label, text] of [
      ['Razón social, o tu nombre y apellidos', BUSINESS.legalName],
      ['NIF', BUSINESS.taxId],
      ['Correo para tus clientes', BUSINESS.email],
      ['Número de registro sanitario', BUSINESS.healthRegistry],
    ] as const)
      await fireEvent.changeText(screen.getByLabelText(label), text);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/necesitas verificar tu identidad/)).toBeTruthy();
    expect(calls.at(-1)?.body).toMatchObject({
      name: 'Casa Marta',
      delivery: true,
      pickup: true,
      deliveryFeeCents: 150,
      opensAt: '12:00',
      seats: 0,
      business: BUSINESS,
    });
  });

  test('el panel enseña lo de hoy sin nombres de clientes y rechaza un pedido', async () => {
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [PANEL, PANEL],
      [`${OWNER}/orders/${PANEL.orders[0]!.id}/rejection`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    expect(await screen.findByText('2 × Fricandó')).toBeTruthy();
    expect(screen.getByLabelText('Pedidos de hoy: 1')).toBeTruthy();
    expect(screen.getByLabelText('Vendido hoy: 24,00 €')).toBeTruthy();
    // La nota de cocina y la de la mesa van enteras: ahí se escriben las alergias.
    expect(screen.getByText('Nota: Poco hecho')).toBeTruthy();
    expect(screen.getByText('21:00 · 4 personas')).toBeTruthy();
    expect(screen.getByText('Una persona celíaca')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar el pedido 004F1' }));
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Rechazar el pedido 004F1' })).at(-1)!,
    );
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/rejection'))).toBe(true));
  });

  test('desde el panel se abre la carta y se agota un plato', async () => {
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [
        PANEL,
        PANEL,
        { ...PANEL, dishes: [{ ...DISH, available: false }] },
      ],
      [`${OWNER}/dishes/${DISH.id}/availability`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Carta' }));
    const onSale = await screen.findByRole('switch', { name: /Fricandó/ });
    expect(onSale.props.accessibilityState.checked).toBe(true);
    await fireEvent.press(onSale);
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: /Fricandó/ }).props.accessibilityState.checked,
      ).toBe(false),
    );
    expect(calls.find((c) => c.path.endsWith('/availability'))?.body).toEqual({ available: false });
  });

  test('sin conexión, el panel dice que no está al día (R3A-03)', async () => {
    mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [PANEL, noAnswer()],
      [`${OWNER}/restaurants/${CARD.id}/pause`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('switch', { name: /Aceptar pedidos/ }));
    expect(await screen.findByText(/^No se ha podido actualizar/)).toBeTruthy();
    expect(screen.getByText('2 × Fricandó')).toBeTruthy();
  });

  test('dos platos agotados seguidos se guardan los dos (R3A-06)', async () => {
    const two = { ...PANEL, dishes: [DISH, { ...DISH, id: ESCALIVADA.id, name: 'Escalivada' }] };
    const calls = mockServer({ [`${OWNER}/restaurants/${CARD.id}`]: [two, two, two] });
    await renderRouter(routes(), { initialUrl: MENU_URL });
    const first = await screen.findByRole('switch', { name: /Fricandó/ });
    const second = screen.getByRole('switch', { name: /Escalivada/ });
    await act(async () => {
      first.props.onClick();
      second.props.onClick();
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.path.endsWith('/availability')).map((c) => c.path)).toEqual([
        `${OWNER}/dishes/${DISH.id}/availability`,
        `${OWNER}/dishes/${ESCALIVADA.id}/availability`,
      ]),
    );
  });

  test('salir de un plato a medias pregunta antes de perderlo (R3A-07)', async () => {
    mockServer({ [`${OWNER}/restaurants/${CARD.id}`]: [PANEL, PANEL] });
    await renderRouter(routes(), { initialUrl: MENU_URL });
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir plato' }));
    await fireEvent.changeText(await screen.findByLabelText('Nombre del plato'), 'Canelones');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Atrás' }).at(-1)!);
    expect(await screen.findByText('¿Salir sin guardar?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre del plato').props.value).toBe('Canelones');
  });

  const VENUE = {
    name: 'Casa Marta',
    address: 'Carrer de Baix 3',
    description: 'Cocina de casa',
    cuisine: 'catalana',
    priceLevel: 2,
    prepMinutes: 20,
    opensAt: '12:00',
    closesAt: '23:30',
    seats: 0,
    delivery: false,
    pickup: true,
    deliveryFeeCents: 0,
    business: BUSINESS,
  };
  const VENUE_PATH = `${OWNER}/restaurants/${CARD.id}/venue`;

  test('la ficha se corrige entera y dice qué falta al salir de cada campo (AUD-05)', async () => {
    const calls = mockServer({ [VENUE_PATH]: [VENUE, null] });
    await renderRouter(routes(), { initialUrl: `/comida/editar/${CARD.id}` });
    const seats = await screen.findByLabelText('Plazas para reservar');
    await fireEvent.changeText(seats, '24a');
    const opens = screen.getByLabelText('Abre a las');
    const closes = screen.getByLabelText('Cierra a las');
    await fireEvent.changeText(closes, '2400');
    await fireEvent(closes, 'blur');
    await fireEvent.changeText(opens, '29');
    expect(screen.queryByText('Escribe una hora como 13:00.')).toBeNull();
    await fireEvent(opens, 'blur');
    expect(await screen.findByText('Escribe una hora como 13:00.')).toBeTruthy();
    await fireEvent.changeText(opens, '1300');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        ...VENUE,
        seats: 24,
        opensAt: '13:00',
        closesAt: '00:00',
      }),
    );
  });

  test('un local con ventas sin cobrar no se cierra, y dice qué hacer', async () => {
    mockServer({
      [VENUE_PATH]: [VENUE],
      [`${OWNER}/restaurants/${CARD.id}`]: [serverFailure(409, 'ORDERS_OPEN')],
    });
    await renderRouter(routes(), { initialUrl: `/comida/editar/${CARD.id}` });
    const close = { name: 'Cerrar el restaurante para siempre' };
    await fireEvent.press(await screen.findByRole('button', close));
    expect(screen.getByText(/se cancelan sus próximas reservas/)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', close).at(-1)!);
    expect(await screen.findByText(/ventas sin cobrar/)).toBeTruthy();
  });

  test('de una mesa que ya ha pasado se dice que no vino, y se corrige (COM-06)', async () => {
    const past = { ...PANEL.reservations[0]!, started: true };
    const attendance = `${OWNER}/reservations/${past.id}/attendance`;
    const only = { ...PANEL, reservations: [], bookingDays: [] };
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [
        { ...only, pastTables: [past] },
        { ...only, pastTables: [{ ...past, noShow: true }] },
        { ...only, pastTables: [past] },
      ],
      [attendance]: [null, null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: /^No vino: / }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Sí vino: / }));
    expect(await screen.findByRole('button', { name: /^No vino: / })).toBeTruthy();
    const sent = calls.filter((c) => c.path === attendance);
    expect(sent.map((c) => c.body)).toEqual([{ came: false }, { came: true }]);
  });

  test('el local se pone en pausa y se cancela una mesa tras confirmarlo', async () => {
    const [booking] = PANEL.reservations;
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [
        PANEL,
        { ...PANEL, restaurant: { ...OWNED, paused: true } },
        { ...PANEL, reservations: [], bookingDays: [] },
      ],
      [`${OWNER}/restaurants/${CARD.id}/pause`]: [null],
      [`${OWNER}/reservations/${booking!.id}/cancellation`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('switch', { name: /Aceptar pedidos/ }));
    expect(await screen.findByText('No entran pedidos nuevos. Las reservas siguen.')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/pause'))?.body).toEqual({ paused: true });
    await fireEvent.press(screen.getByRole('button', { name: /^Cancelar la reserva: / }));
    expect(await screen.findByText(/Avisamos a quien reservó/)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar la reserva' }).at(-1)!);
    await waitFor(() => expect(screen.queryByText('Una persona celíaca')).toBeNull());
  });

  test('una incidencia enseña lo que se pide y hasta cuándo, y se contesta', async () => {
    const claim = {
      orderId: id('004c9'),
      reason: 'falta-algo',
      text: 'Faltaba el postre',
      items: [{ name: 'Fricandó', quantity: 1 }],
      totalCents: 3090,
      refundCents: 1450,
      createdAt: '2026-12-21T20:00:00.000Z',
    };
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [{ ...PANEL, claims: [claim] }, PANEL],
      // Ya se había contestado y se perdió la respuesta: no es un fallo (R3A-09).
      [`${OWNER}/orders/${claim.orderId}/claim`]: [serverFailure(409, 'CONFLICT')],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    expect(await screen.findByText(/^Pide 14,50\s€ de los 30,90\s€ que pagó\.$/)).toBeTruthy();
    expect(screen.getByText(/^Contesta antes de: /)).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Devolver lo reclamado del pedido 004C9' }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Devolver lo reclamado' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/claim'))?.body).toEqual({ refund: true }),
    );
    await waitFor(() => expect(screen.queryByText(/^Pide 14,50/)).toBeNull());
    expect(screen.queryByRole('button', { name: 'Devolver lo reclamado' })).toBeNull();
  });

  test('decir que no a una incidencia deja explicarlo, y la mesa que ha llegado no se cancela', async () => {
    const claim = {
      orderId: id('004c9'),
      reason: 'no-llego',
      text: '',
      items: [{ name: 'Fricandó', quantity: 1 }],
      totalCents: 3090,
      refundCents: 3090,
      createdAt: '2026-12-21T20:00:00.000Z',
      orderedMode: 'recoger',
      orderedAt: '2026-12-21T18:00:00.000Z',
    };
    const reservations = PANEL.reservations.map((table) => ({ ...table, started: true }));
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [{ ...PANEL, reservations, claims: [claim] }, PANEL],
      [`${OWNER}/orders/${claim.orderId}/claim`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    expect(await screen.findByText('No me lo han dado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Cancelar la reserva: / })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^No estoy de acuerdo con/ }));
    await fireEvent.changeText(await screen.findByLabelText('Qué pasó'), 'Se lo llevó a las 21:10');
    await fireEvent.press(screen.getByRole('button', { name: 'No estoy de acuerdo' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/claim'))?.body).toEqual({
        refund: false,
        answer: 'Se lo llevó a las 21:10',
      }),
    );
  });

  test('una dieta que choca con los alérgenos no deja guardar y dice por qué', async () => {
    mockServer({ [`${OWNER}/restaurants/${CARD.id}`]: [PANEL] });
    await renderRouter(routes(), { initialUrl: `/comida/plato/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Contiene Gluten' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sin gluten' }));
    expect(await screen.findByText(/no puede ser sin gluten/)).toBeTruthy();
  });

  test('un plato nuevo declara sus alérgenos y su precio va en céntimos', async () => {
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [PANEL],
      [`${OWNER}/restaurants/${CARD.id}/dishes`]: [DISH],
    });
    await renderRouter(routes(), { initialUrl: `/comida/plato/${CARD.id}` });
    await fireEvent.changeText(await screen.findByLabelText('Nombre del plato'), 'Fricandó');
    await fireEvent.changeText(screen.getByLabelText('Sección de la carta'), 'Platos');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Precio (€)'), '12,50');
    await fireEvent.press(screen.getAllByText('Gluten')[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.body).toEqual({
      section: 'Platos',
      name: 'Fricandó',
      description: '',
      priceCents: 1250,
      allergens: ['gluten'],
      traces: [],
      diets: [],
    });
  });

  test('editar un plato lo trae relleno y guarda la corrección', async () => {
    const calls = mockServer({
      [`${OWNER}/restaurants/${CARD.id}`]: [PANEL, PANEL],
      [`${OWNER}/dishes/${DISH.id}`]: [undefined],
    });
    await renderRouter(routes(), { initialUrl: MENU_URL });
    await fireEvent.press(await screen.findByRole('button', { name: `Editar ${DISH.name}` }));
    const price = await screen.findByLabelText('Precio (€)');
    expect(screen.getByLabelText('Nombre del plato').props.value).toBe(DISH.name);
    await fireEvent.changeText(price, '13,5');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `${OWNER}/dishes/${DISH.id}`)?.body).toMatchObject({
        name: DISH.name,
        priceCents: 1350,
        allergens: DISH.allergens,
      }),
    );
  });

  test('el dueño responde a una reseña y la respuesta queda a la vista', async () => {
    const review = {
      id: id('004e1'),
      stars: 4,
      text: 'Buen arroz.',
      mine: false,
      reply: null,
      updatedAt: '2026-12-20T12:00:00.000Z',
    };
    const list = (reply: string | null) => ({
      rating: { average: 4, count: 1 },
      reviews: [{ ...review, reply }],
      canReview: false,
    });
    const calls = mockServer({
      [`${RESTAURANT_PATH}/reviews`]: [list(null), list('Gracias por venir')],
      [`${OWNER}/reviews/${review.id}/reply`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/comida/resenas/${CARD.id}?responder=1` });
    await fireEvent.press(
      await screen.findByRole('button', { name: /^Responder a la reseña de 4 estrellas del/ }),
    );
    await fireEvent.changeText(await screen.findByLabelText('Tu respuesta'), ' Gracias por venir ');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Respuesta del restaurante')).toBeTruthy();
    expect(screen.getByText('Gracias por venir')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Cambiar la respuesta/ })).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/reply'))?.body).toEqual({
      text: 'Gracias por venir',
      seen: review.updatedAt,
    });
  });

  test('la ficha lleva a las ofertas de empleo del restaurante', async () => {
    compileWith();
    mockServer({
      [RESTAURANT_PATH]: [RESTAURANT],
      [`/v1/trabajo/restaurants/${CARD.id}/jobs`]: [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Trabaja aquí' }));
    expect(await screen.findByText('No hay ofertas abiertas')).toBeTruthy();
  });

  test('cobra lo pendiente tras confirmarlo y comparte la factura de la comisión (COM-29, EMP-04)', async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const settled = {
      id: id('004f9'),
      orders: 1,
      grossCents: 2400,
      commissionCents: 240,
      netCents: 2160,
      shippingCents: 380,
      paid: true,
      createdAt: '2026-12-22T10:00:00.000Z',
    };
    const path = `${OWNER}/restaurants/${CARD.id}/settlements`;
    const calls = mockServer({
      [path]: [
        {
          pending: { orders: 1, netCents: 2160 },
          waiting: { orders: 2, netCents: 3000 },
          disputed: { orders: 1, netCents: 900 },
          settlements: [],
        },
        settled,
        {
          restaurantName: 'Casa Marta',
          pending: { orders: 0, netCents: 0 },
          settlements: [settled],
        },
      ],
    });
    await renderRouter(routes(), {
      initialUrl: `/comida/liquidaciones/${CARD.id}`,
    });
    expect(await screen.findByText('1 pedido cerrado')).toBeTruthy();
    // Lo que aún no se puede cobrar, con su motivo (R2B-03).
    expect(screen.getByText('En plazo de reclamación')).toBeTruthy();
    expect(screen.getByText('Con una incidencia abierta')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cobrar 21,60 €' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cobrar 21,60 €' })[0]!);
    expect(await screen.findByText(/1 pedido · comisión 2,40 €/)).toBeTruthy();
    expect(calls).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Cobrar/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Compartir la factura/ }));
    const message = share.mock.calls[0]![0] as { message: string };
    expect(message.message).toContain('Factura de comisión de LUMEN · Casa Marta');
    expect(message.message).toMatch(/Comisión de LUMEN \(10 %\): 2,40\s€/);
    expect(message.message).toMatch(/Ingresado: 21,60\s€/);
    expect(message.message).toMatch(/Envíos, que son para LUMEN .*: 3,80\s€/);
    share.mockRestore();
  });
});

describe('Portada personal, recomendar y descuentos (COM-01, COM-08, COM-19)', () => {
  const HOME = {
    again: [CARD],
    forYou: [],
    deals: [
      {
        ...CARD,
        id: '01900000-0000-7000-8000-0000000005f1',
        name: 'Can Segre',
        bookingDiscountPercent: 15,
      },
    ],
    friends: [
      {
        restaurant: { ...CARD, id: '01900000-0000-7000-8000-0000000005f2', name: 'Forno Ponent' },
        people: [
          {
            accountId: '01900000-0000-7000-8000-000000000002',
            username: 'laiagiro',
            displayName: 'Laia Giró',
            verified: true,
          },
        ],
        others: 2,
      },
    ],
  };

  test('la portada enseña solo los módulos con algo y los quita al buscar', async () => {
    mockServer({
      // Sin historial, «Para ti» son los de los descuentos: no se dice dos veces ni se finge (R5A-05).
      '/v1/comida/home': [{ ...HOME, forYou: HOME.deals, personal: false }],
      '/v1/comida/restaurants': [{ restaurants: [CARD] }, { restaurants: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/comida' });
    expect(await screen.findByText('Pide otra vez')).toBeTruthy();
    expect(screen.getByText('Recomendado por Laia y 2 más')).toBeTruthy();
    expect(screen.getByText('Descuento al reservar')).toBeTruthy();
    expect(screen.getByText('−15 % al reservar')).toBeTruthy();
    expect(screen.queryByText('Para ti')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Buscar restaurante o plato'), 'sushi');
    await waitFor(() => expect(screen.queryByText('Pide otra vez')).toBeNull());
  });

  test('a quien ya ha pedido se le pregunta una vez si se pueden usar sus pedidos (NUC-10)', async () => {
    const consent = (decidedAt: string | null) => ({
      consents: [
        { purpose: 'cross_orders_food', granted: !!decidedAt, version: '2026-12', decidedAt },
      ],
    });
    const calls = mockServer({
      '/v1/comida/home': [HOME, HOME],
      '/v1/comida/restaurants': [{ restaurants: [CARD] }],
      '/v1/consents': [
        consent(null),
        consent('2026-12-25T10:00:00.000Z'),
        consent('2026-12-25T10:00:00.000Z'),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/comida' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Permitir' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Permitir' })).toBeNull());
    expect(calls.filter((c) => c.path === '/v1/consents')[1]?.body).toEqual({
      decisions: [{ purpose: 'cross_orders_food', granted: true }],
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/comida/home').length).toBeGreaterThan(1),
    );
  });

  test('recomendar un restaurante lo marca y se puede quitar', async () => {
    const calls = mockServer({
      [RESTAURANT_PATH]: [RESTAURANT, { ...RESTAURANT, recommended: true }],
    });
    await renderRouter(routes(), { initialUrl: `/comida/restaurante/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Recomendar' }));
    expect(await screen.findByRole('button', { name: 'Lo recomiendas' })).toBeTruthy();
    expect(calls.some((c) => c.path === `${RESTAURANT_PATH}/recommendation`)).toBe(true);
  });
});

describe('Pedido de grupo (COM-14)', () => {
  const GROUP = {
    id: '01900000-0000-7000-8000-0000000005a1',
    restaurantId: CARD.id,
    restaurantName: CARD.name,
    mode: 'domicilio',
    address: 'Carrer Major 14, 2n 1a',
    open: true,
    host: true,
    feePending: false,
    parts: [
      {
        person: {
          accountId: '01900000-0000-7000-8000-000000000002',
          username: 'laiagiro',
          displayName: 'Laia Giró',
          verified: true,
        },
        mine: false,
        itemCount: 2,
        totalCents: 1780,
      },
    ],
  };
  const GROUP_PATH = `/v1/comida/groups/${GROUP.id}`;

  test('se ve quién ha pedido y cuánto, y quien lo abrió puede cerrarlo', async () => {
    const calls = mockServer({ [GROUP_PATH]: [GROUP, { ...GROUP, open: false }] });
    await renderRouter(routes(), { initialUrl: `/comida/grupo/${GROUP.id}` });
    expect(await screen.findByText('Laia Giró')).toBeTruthy();
    expect(screen.getByText('2 platos')).toBeTruthy();
    expect(screen.getByText('Ya está pagado')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Añadir mi parte' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar el grupo' }));
    expect(await screen.findByText(/no se puede volver a abrir/)).toBeTruthy();
    expect(calls.some((c) => c.path === `${GROUP_PATH}/close`)).toBe(false);
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cerrar el grupo' }).at(-1)!);
    expect(await screen.findByText('El grupo está cerrado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Añadir mi parte' })).toBeNull();
    expect(calls.some((c) => c.path === `${GROUP_PATH}/close`)).toBe(true);
  });

  test('un enlace que no existe lo dice en vez de quedarse en blanco', async () => {
    mockServer({ [GROUP_PATH]: [serverFailure(404, 'NOT_FOUND')] });
    await renderRouter(routes(), { initialUrl: `/comida/grupo/${GROUP.id}` });
    expect(await screen.findByText('No encontramos este pedido de grupo')).toBeTruthy();
  });
});

describe('Planificador de cita (CIT-25)', () => {
  const PEER = '01900000-0000-7000-8000-00000000c1a5';
  const card = { ...CARD, id: '01900000-0000-7000-8000-00000000d001', name: 'Can Segre' };
  const laia = { accountId: PEER, username: 'laia', displayName: 'Laia Giró', verified: true };

  test('propone un sitio recomendado por amistades y deja el mensaje para ese chat', async () => {
    mockServer({
      '/v1/comida/home': [
        {
          again: [],
          forYou: [],
          deals: [],
          friends: [{ restaurant: card, people: [laia], others: 0 }],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/comida/plan?con=${PEER}` });
    expect(
      await screen.findByText('Sitios que recomiendan personas a las que sigues.'),
    ).toBeTruthy();
    // Sin elegir sitio no se propone nada.
    await fireEvent.press(screen.getByRole('button', { name: 'Elige un sitio' }));
    expect(takeChatDraft(PEER)).toBeNull();
    await fireEvent.press(screen.getByText('Can Segre'));
    expect(screen.getByRole('button', { name: 'Elige una hora' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '13:30' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Escribirlo en el chat' }));
    // Solo lo recoge el chat de esa persona, y una vez.
    expect(takeChatDraft('otra')).toBeNull();
    expect(takeChatDraft(PEER)).toMatch(/^¿Te apetece ir a Can Segre el .+ a las 13:30\?$/);
    expect(takeChatDraft(PEER)).toBeNull();
  });

  test('un sitio que está en dos grupos se propone una sola vez (R4B-05)', async () => {
    const friends = [{ restaurant: card, people: [laia], others: 0 }];
    mockServer({ '/v1/comida/home': [{ again: [card], forYou: [card], deals: [], friends }] });
    await renderRouter(routes(), { initialUrl: `/comida/plan?con=${PEER}` });
    expect(await screen.findAllByText('Can Segre')).toHaveLength(1);
  });

  test('hoy solo se proponen las horas que quedan (MEJ-05)', async () => {
    mockServer({ '/v1/comida/home': [{ again: [card], forYou: [], deals: [], friends: [] }] });
    await renderRouter(routes(), { initialUrl: `/comida/plan?con=${PEER}` });
    const day = (name: RegExp) => screen.getByRole('button', { name });
    await screen.findByText('Can Segre');
    // El router de las pruebas vuelve al reloj de verdad al arrancar: se cambia después.
    jest.useFakeTimers({ now: new Date().setHours(19, 0) });
    const weekday = new Intl.DateTimeFormat('es', { weekday: 'long' });
    const [today, tomorrow] = [0, 1].map(
      (offset) => new RegExp(`^${weekday.format(Date.now() + offset * 86_400_000)}`),
    );
    // De noche se abre sin «hoy»: elegir un día vuelve a mirar la hora.
    await fireEvent.press(day(tomorrow!));
    await fireEvent.press(day(today!));
    expect(screen.queryByRole('button', { name: '18:00' })).toBeNull();
    expect(screen.getByRole('button', { name: '20:30' })).toBeTruthy();
    expect(screen.getByText(/Abierto hasta las/)).toBeTruthy();
    await fireEvent.press(day(tomorrow!));
    expect(screen.getByRole('button', { name: '18:00' })).toBeTruthy();
    jest.useRealTimers();
  });

  test('sin recomendaciones ni sitios habituales lo dice', async () => {
    mockServer({ '/v1/comida/home': [{ again: [], forYou: [], deals: [], friends: [] }] });
    await renderRouter(routes(), { initialUrl: `/comida/plan?con=${PEER}` });
    expect(await screen.findByText('Aún no hay sitios que proponer')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Escribirlo en el chat' })).toBeNull();
  });
});
