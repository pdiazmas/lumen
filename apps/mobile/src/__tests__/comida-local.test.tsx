import type { Dish, KitchenOrder, RestaurantPanel, Review } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  deliverTo,
  joinGroup,
  resetCart,
  setDelivery,
  setLine,
  syncAddresses,
  useCart,
} from '@/pillars/comida/cartStore';
import { cancellationText, claimUntil, dayFromToday } from '@/pillars/comida/texts';
import { CARD } from '@/testing/comidaFixtures';
import { orderTicket } from '@/pillars/comida/ticket';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

/** Un local con mucho trabajo y los pasos que dejaban a medias (ronda 6). */

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const VENUE = `/v1/comida/owner/restaurants/${CARD.id}`;
const DISH: Dish = {
  id: id(1),
  name: 'Fricandó',
  description: '',
  priceCents: 1450,
  allergens: [],
  traces: [],
  diets: [],
};
const RESTAURANT = {
  ...CARD,
  description: '',
  address: 'Carrer Major 12, Lleida',
  sections: [{ name: 'Platos', dishes: [DISH] }],
};
const kitchen = (n: number, change: Partial<KitchenOrder> = {}): KitchenOrder => ({
  id: id(n),
  status: 'en-cocina',
  mode: 'domicilio',
  items: [{ name: `Plato ${n}`, quantity: 1, note: '' }],
  subtotalCents: 1000,
  canReject: true,
  groupId: null,
  createdAt: '2026-12-21T20:00:00.000Z',
  ...change,
});
const table = (n: number, date: string) => ({
  id: id(n),
  date,
  time: '21:00',
  partySize: 2,
  occasion: 'ninguna' as const,
  notes: `Nota ${n}`,
});
const PANEL: RestaurantPanel = {
  restaurant: {
    id: CARD.id,
    name: 'Casa Marta',
    open: true,
    rating: null,
    bookingDiscountPercent: 0,
    opensAt: '12:00',
    closesAt: '23:30',
  },
  details: { description: 'Cocina de casa', seats: 40 },
  missing: [],
  ordersToday: 0,
  salesTodayCents: 0,
  orders: [],
  reservations: [],
  dishes: [],
};

beforeEach(async () => {
  await signedIn();
  resetCart();
});

const open = (initialUrl: string) => renderRouter(routes(), { initialUrl });
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));

describe('Panel con mucho trabajo', () => {
  test('los atajos del panel tienen su nombre, no una clave (R9A-01)', async () => {
    mockServer({ [VENUE]: [PANEL] });
    await renderRouter(routes(), { initialUrl: `/comida/panel/${CARD.id}` });
    for (const name of ['Carta', 'Pedidos', 'Reseñas y respuestas', 'Cobros'])
      expect(await screen.findByRole('button', { name })).toBeTruthy();
    expect(screen.queryAllByText(/^comida\./)).toEqual([]);
  });

  test('lo que ya ha salido va en una línea, fuera de la cocina (R6A-01)', async () => {
    const gone = kitchen(12, { status: 'en-camino', canReject: false });
    mockServer({ [VENUE]: [{ ...PANEL, orders: [kitchen(11), gone] }] });
    await open(`/comida/panel/${CARD.id}`);
    expect(await screen.findByText('Para cocina')).toBeTruthy();
    expect(screen.getByText('Fuera de cocina')).toBeTruthy();
    expect(screen.getByText(/^En camino · .* · 1 × Plato 12$/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Rechazar el pedido/ })).toHaveLength(1);
  });

  test('cada día dice cuánta gente viene, y las mesas que faltan se piden al abrirlo (R6A-02)', async () => {
    const [near, far] = ['2027-01-10', '2027-01-11'];
    const calls = mockServer({
      [VENUE]: [
        {
          ...PANEL,
          reservations: [table(21, near!)],
          bookingDays: [
            { date: near, tables: 1, people: 2 },
            { date: far, tables: 65, people: 130 },
          ],
        },
      ],
      [`${VENUE}/bookings`]: [{ reservations: [table(22, far!)] }],
    });
    await open(`/comida/panel/${CARD.id}`);
    expect(await screen.findByText('Nota 21')).toBeTruthy();
    await press(/130 personas\. 65 mesas/);
    expect(await screen.findByText('Nota 22')).toBeTruthy();
    expect(calls.at(-1)?.path).toContain('/bookings');
    // La misma fila lo recoge, y dice si está abierto (R7A-06).
    const day = () => screen.getByRole('button', { name: /130 personas/ });
    expect(day()).toBeExpanded();
    await fireEvent.press(day());
    expect(day()).toBeCollapsed();
    expect(screen.queryByText('Nota 22')).toBeNull();
  });

  test('«Pedidos» enseña qué se devolvió y por qué, y sigue por páginas (R6A-03)', async () => {
    const refunded = kitchen(31, {
      status: 'entregado',
      canReject: false,
      returnedCents: 400,
      complaint: { reason: 'falta-algo', text: 'Sin el postre' },
    });
    mockServer({
      [`${VENUE}/orders`]: [{ orders: [refunded], next: refunded.id }, { orders: [kitchen(30)] }],
    });
    await open(`/comida/ventas/${CARD.id}`);
    expect(await screen.findByText(/Devuelto: 4,00\s€ · Falta algo · Sin el postre/)).toBeTruthy();
    await press('Ver más');
    expect(await screen.findByText(/1 × Plato 30/)).toBeTruthy();
  });

  test('el dueño ve solo las reseñas sin contestar (R6A-04)', async () => {
    const review = (n: number, reply: string | null): Review => ({
      id: id(n),
      stars: 2,
      text: `Reseña ${n}`,
      mine: false,
      reply,
      updatedAt: '2026-12-20T20:00:00.000Z',
    });
    const list = (reviews: Review[]) => ({ rating: null, reviews, canReview: false });
    mockServer({
      [`/v1/comida/restaurants/${CARD.id}/reviews`]: [
        list([review(41, 'Gracias'), review(42, null)]),
        list([review(42, null)]),
      ],
    });
    await open(`/comida/resenas/${CARD.id}?responder=1`);
    expect(await screen.findByText('Reseña 41')).toBeTruthy();
    await press('Sin contestar');
    await waitFor(() => expect(screen.queryByText('Reseña 41')).toBeNull());
    expect(screen.getByText('Reseña 42')).toBeTruthy();
  });

  test('la carta va por secciones y se busca sin acentos (R6A-06)', async () => {
    const dishes = Array.from({ length: 12 }, (_, i) => ({
      ...DISH,
      id: id(50 + i),
      name: i ? `Plato ${i}` : 'Fricandó',
      section: i % 2 ? 'Postres' : 'Segundos',
      available: true,
    }));
    mockServer({ [VENUE]: [{ ...PANEL, dishes }] });
    await open(`/comida/carta/${CARD.id}`);
    expect(await screen.findByText('Postres')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Buscar en la carta'), 'fricando');
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.queryByText('Postres')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Buscar en la carta'), 'sopa');
    expect(screen.getByText('Ningún plato se llama así.')).toBeTruthy();
  });

  test('con varios locales se ve en cuál hay trabajo (R6A-08)', async () => {
    const venue = { ...PANEL.restaurant, toPrepare: 3, toAnswer: 1 };
    mockServer({ '/v1/comida/owner/restaurants': [{ restaurants: [venue] }] });
    await open('/comida/mis-restaurantes');
    expect(
      await screen.findByText(/^1 incidencia por contestar · 3 pedidos por preparar/),
    ).toBeTruthy();
  });
});

describe('Cobrar sin cuenta de Banco (R6B-03)', () => {
  test('lo que no se pudo ingresar sigue por cobrar, y se puede abrir la cuenta', async () => {
    const path = `${VENUE}/settlements`;
    const unpaid = {
      id: id(61),
      orders: 1,
      grossCents: 850,
      commissionCents: 85,
      netCents: 765,
      paid: false,
      createdAt: '2026-12-22T10:00:00.000Z',
    };
    mockServer({
      [path]: [
        { pending: { orders: 1, netCents: 765 }, settlements: [] },
        serverFailure(404, 'NOT_FOUND'),
        { pending: { orders: 0, netCents: 0 }, settlements: [unpaid] },
      ],
    });
    await open(`/comida/liquidaciones/${CARD.id}`);
    await press('Cobrar 7,65 €');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cobrar 7,65 €' })[0]!);
    expect(await screen.findByText(/necesitas una cuenta de Banco/)).toBeTruthy();
    expect(screen.getByText('1 pedido cerrado')).toBeTruthy();
    await press('Abrir mi cuenta de Banco');
    expect(screen).toHavePathname('/banco');
  });
});

describe('Pedido de grupo (R6B-01, R6B-11)', () => {
  const GROUP = {
    id: id(71),
    restaurantId: CARD.id,
    restaurantName: CARD.name,
    mode: 'domicilio' as const,
    address: 'Plaça Sant Joan 3',
    open: true,
    host: false,
    feePending: false,
    freeDelivery: true as const,
    parts: [],
  };
  const mine = { address: 'Carrer Nou 3', instructions: 'Timbre MARTA', contactless: true };

  const openGroup = () => {
    mockServer({
      [`/v1/comida/groups/${GROUP.id}`]: [GROUP],
      [`/v1/comida/restaurants/${CARD.id}`]: [RESTAURANT],
    });
    return open(`/comida/grupo/${GROUP.id}`);
  };

  test('las instrucciones de mi casa no van a la de quien abrió el grupo', () => {
    setDelivery(mine);
    joinGroup(GROUP);
    expect(useCart.getState().part).toEqual({ instructions: '', contactless: false });
    expect(useCart.getState().delivery).toEqual(mine);
  });

  test('quien lo abrió conserva las suyas, y volver a entrar no borra lo escrito', () => {
    setDelivery({ ...mine, address: GROUP.address });
    joinGroup({ ...GROUP, host: true });
    expect(useCart.getState().part).toEqual({ instructions: 'Timbre MARTA', contactless: true });
    setDelivery({ instructions: 'Otra cosa' });
    joinGroup({ ...GROUP, host: true });
    expect(useCart.getState().part.instructions).toBe('Timbre MARTA');
  });

  test('el carrito del grupo las enseña vacías y manda las que se escriban', async () => {
    setDelivery(mine);
    joinGroup(GROUP);
    setLine(CARD.id, { dishId: DISH.id, name: DISH.name, quantity: 1, note: '' });
    const calls = mockServer({
      [`/v1/comida/restaurants/${CARD.id}`]: [RESTAURANT],
      '/v1/comida/addresses': [{ addresses: [] }],
      [`/v1/comida/groups/${GROUP.id}`]: [GROUP],
      '/v1/comida/orders': [serverFailure(402, 'INSUFFICIENT_FUNDS')],
    });
    await open('/comida/carrito');
    const field = await screen.findByLabelText('Instrucciones de entrega');
    expect(field.props.value).toBe('');
    await fireEvent.changeText(field, 'Llama al 2.º');
    await press(/^Pagar 14,50/);
    await press('Pagar ahora');
    // Sin saldo, el mismo botón lleva a recargar (R6B-04).
    await press('Recargar');
    expect(calls.find((c) => c.path === '/v1/comida/orders')?.body).toMatchObject({
      address: GROUP.address,
      instructions: 'Llama al 2.º',
      contactless: false,
    });
    expect(screen).toHavePathname('/banco/recargar');
    expect(screen).toHaveSearchParams({ volver: 'compra' });
  });

  test('con mi parte ya en el carrito, el grupo lleva a él (R9A-11)', async () => {
    joinGroup(GROUP);
    setLine(CARD.id, { dishId: DISH.id, name: DISH.name, quantity: 1, note: '' });
    await openGroup();
    await press('Ver mi parte en el carrito');
    expect(screen).toHavePathname('/comida/carrito');
  });

  test('sin envío que pagar lo dice, y sustituir otro carrito se pregunta', async () => {
    setLine(id(99), { dishId: DISH.id, name: DISH.name, quantity: 1, note: '' });
    await openGroup();
    expect(await screen.findByText('Envío gratis')).toBeTruthy();
    await press('Añadir mi parte');
    expect(await screen.findByText(/^Ya tienes platos de otro restaurante/)).toBeTruthy();
    expect(useCart.getState().restaurantId).toBe(id(99));
    await press('Sustituir el carrito');
    await waitFor(() => expect(useCart.getState().groupId).toBe(GROUP.id));
  });
});

test('una lista creada desde un restaurante nace con él dentro (R6B-06)', async () => {
  const list = { id: id(81), name: 'Para cenar', shared: false, restaurantIds: [] };
  const calls = mockServer({
    [`/v1/comida/restaurants/${CARD.id}`]: [RESTAURANT],
    '/v1/comida/lists': [
      { lists: [] },
      { lists: [list] },
      { lists: [{ ...list, restaurantIds: [CARD.id] }] },
    ],
    [`/v1/comida/lists/${list.id}/restaurants/${CARD.id}`]: [null],
  });
  await open(`/comida/restaurante/${CARD.id}`);
  await press('Guardar en una lista');
  await fireEvent.changeText(await screen.findByLabelText('Nombre de la lista'), 'Para cenar');
  await press('Crear lista');
  const box = await screen.findByRole('button', { name: 'Para cenar' });
  expect(box.props.accessibilityValue.text).toBe('marcada');
  expect(calls.map((c) => c.path)).toContain(`/v1/comida/lists/${list.id}/restaurants/${CARD.id}`);
});

test('un grupo mayor que el local no espera un sitio que no puede haber (R6B-05)', async () => {
  mockServer({
    [`/v1/comida/restaurants/${CARD.id}/availability`]: [
      { slots: [{ time: '21:00', free: false }], discountPercent: 0, seats: 4 },
    ],
    '/v1/comida/waitlist': [{ entries: [] }],
  });
  await open(`/comida/reservar/${CARD.id}?personas=6&dia=${dayFromToday(1)}`);
  expect(await screen.findByText('Este restaurante solo tiene 4 plazas.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /21:00/ })).toBeNull();
});

test('las condiciones de Comida empiezan por lo de Comida (R6B-09)', async () => {
  mockServer({});
  await open('/legal/terminos?pilar=comida');
  const headings = await screen.findAllByRole('header');
  const titles = headings.map((heading) => String(heading.props.children));
  expect(titles.findIndex((title) => /Comida/.test(title))).toBeLessThan(
    titles.indexOf('Qué es LUMEN'),
  );
});

describe('Dirección del carrito (R7A-01, R7B-04)', () => {
  const home = {
    id: id(91),
    label: 'Casa',
    line: 'Carrer Vell 1',
    instructions: 'Timbre 3',
    contactless: true,
  };
  const moved = { ...home, id: id(92), line: 'Carrer Nou 99', instructions: 'Timbre 1' };
  const other = { ...home, id: id(93), line: 'Carrer Major 5' };
  const address = () => useCart.getState().delivery.address;

  test('la que se corrige borrándola y creándola otra vez se cambia en el carrito', () => {
    syncAddresses([home]);
    expect(address()).toBe(home.line);
    syncAddresses([moved]);
    expect(useCart.getState().delivery).toMatchObject({
      address: moved.line,
      instructions: 'Timbre 1',
    });
  });

  test('si quedan varias, hay que elegir; la escrita a mano no se toca', () => {
    deliverTo(home);
    syncAddresses([moved, other]);
    expect(useCart.getState().delivery).toEqual({
      address: '',
      instructions: '',
      contactless: false,
    });
    setDelivery({ address: 'Plaça Sant Joan 3' });
    syncAddresses([moved]);
    expect(address()).toBe('Plaça Sant Joan 3');
  });

  test('las instrucciones de casa no van al grupo que se abrió para otra dirección', () => {
    deliverTo(home);
    joinGroup({ id: id(94), restaurantId: CARD.id, host: true, address: 'Rambla Ferran 2' });
    expect(useCart.getState().part).toEqual({ instructions: '', contactless: false });
  });
});

test('la hora de la reserva se puede guardar aunque ya no se ofrezca (R7A-02)', async () => {
  const today = dayFromToday(0);
  const booking = {
    id: id(95),
    restaurantId: CARD.id,
    restaurantName: CARD.name,
    address: 'Carrer Major 12, Lleida',
    date: today,
    time: '18:00',
    partySize: 3,
    occasion: 'ninguna' as const,
    notes: '',
    status: 'confirmada' as const,
    discountPercent: 0,
  };
  const calls = mockServer({
    '/v1/comida/reservations': [{ reservations: [booking] }],
    [`/v1/comida/restaurants/${CARD.id}/availability`]: [
      { slots: [{ time: '18:30', free: true }], discountPercent: 0 },
      { slots: [{ time: '18:30', free: true }], discountPercent: 0 },
    ],
    '/v1/comida/waitlist': [{ entries: [] }],
    [`/v1/comida/reservations/${booking.id}`]: [null],
  });
  await open(`/comida/reservar/${CARD.id}?reserva=${booking.id}`);
  await press('2 personas');
  await press('Guardar cambios');
  await waitFor(() =>
    expect(calls.find((c) => c.path.endsWith(booking.id))?.body).toMatchObject({
      time: '18:00',
      partySize: 2,
    }),
  );
});

test('dos mesas iguales no se confunden al cancelarlas (R7A-05)', async () => {
  const day = '2027-01-10';
  mockServer({
    [VENUE]: [
      {
        ...PANEL,
        reservations: [table(96, day), table(97, day)],
        bookingDays: [{ date: day, tables: 2, people: 4 }],
      },
    ],
  });
  await open(`/comida/panel/${CARD.id}`);
  await press(/^Cancelar la reserva: .*21:00, 2 personas, mesa 2 de 2$/);
  expect(await screen.findByText(/mesa 2 de 2 · Nota 97\. Avisamos/)).toBeTruthy();
});

test('una reseña propia se borra después de confirmarlo (R8B-03)', async () => {
  const mine: Review = {
    id: id(30),
    stars: 2,
    text: 'Llegó frío',
    mine: true,
    reply: null,
    updatedAt: '2026-12-20T20:00:00.000Z',
  };
  const calls = mockServer({
    [`/v1/comida/restaurants/${CARD.id}/reviews`]: [
      { rating: { average: 2, count: 1 }, canReview: true, reviews: [mine] },
      { rating: null, canReview: true, reviews: [] },
    ],
    [`/v1/comida/restaurants/${CARD.id}/review`]: [undefined],
  });
  await renderRouter(routes(), { initialUrl: `/comida/resenas/${CARD.id}` });
  await fireEvent.press(await screen.findByRole('button', { name: 'Borrar mi reseña' }));
  await fireEvent.press(screen.getAllByRole('button', { name: 'Borrar mi reseña' }).at(-1)!);
  expect(await screen.findByRole('button', { name: 'Escribir reseña' })).toBeTruthy();
  expect(screen.queryByText('Llegó frío')).toBeNull();
  expect(calls).toHaveLength(3);
});

test('el plazo para reclamar cuenta desde que se entrega o se acaba la recogida (R8B-06)', () => {
  const readyAt = '2026-12-21T12:00:00.000Z';
  const etaAt = '2026-12-21T12:15:00.000Z';
  expect(claimUntil({ mode: 'domicilio', readyAt, etaAt })).toBe('2026-12-22T12:15:00.000Z');
  const pickup = Date.parse(claimUntil({ mode: 'recoger', readyAt, etaAt: readyAt }));
  expect(pickup).toBeGreaterThan(Date.parse('2026-12-22T12:00:00.000Z'));
});

test('cancelar solo habla del envío si se paga (R8B-06)', () => {
  const key = (deliveryFeeCents: number, groupId?: string) =>
    cancellationText({ deliveryFeeCents, groupId }, ((name: string) => name) as never);
  expect(key(0)).toBe('comida.cancellationPickup');
  expect(key(0, id(1))).toBe('comida.cancellationPickup');
  expect(key(250)).toBe('comida.cancellationDelivery');
  expect(key(250, id(1))).toBe('comida.cancellationGroupFee');
});

describe('Mi propio restaurante, visto como cliente (R9A-02, R9A-06)', () => {
  const path = `/v1/comida/restaurants/${CARD.id}`;

  test('un plato dice por qué no se puede pedir y lleva al panel', async () => {
    mockServer({ [path]: [{ ...RESTAURANT, mine: true }], [`${VENUE}/panel`]: [PANEL] });
    await open(`/comida/restaurante/${CARD.id}`);
    await fireEvent.press(await screen.findByText('Fricandó'));
    expect(screen.getByText('Es tu restaurante: no puedes pedir en él.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Añadir ·/ })).toBeNull();
    await press('Panel del restaurante');
    expect(screen).toHavePathname(`/comida/panel/${CARD.id}`);
    // La hoja del plato no se queda delante (R10B-01).
    expect(screen.queryByText('Es tu restaurante: no puedes pedir en él.')).toBeNull();
  });

  test('el carrito no deja pagar en él', async () => {
    setLine(CARD.id, { dishId: DISH.id, name: DISH.name, quantity: 1, note: '' });
    mockServer({ [path]: [{ ...RESTAURANT, mine: true }] });
    await open('/comida/carrito');
    expect(await screen.findByRole('button', { name: 'Panel del restaurante' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pagar/ })).toBeNull();
  });

  test('en pausa, el carrito no dice que esté cerrado', async () => {
    setLine(CARD.id, { dishId: DISH.id, name: DISH.name, quantity: 1, note: '' });
    mockServer({ [path]: [{ ...RESTAURANT, open: false, opensAt: undefined }] });
    await open('/comida/carrito');
    expect(await screen.findByRole('button', { name: 'Ahora no acepta pedidos' })).toBeTruthy();
    expect(screen.queryByText(/errado/)).toBeNull();
  });
});

test('la carta dice la dieta de cada plato sin abrirlo (R9A-03)', async () => {
  const sections = [{ name: 'Platos', dishes: [{ ...DISH, diets: ['vegano', 'sin-gluten'] }] }];
  mockServer({ [`/v1/comida/restaurants/${CARD.id}`]: [{ ...RESTAURANT, sections }] });
  await open(`/comida/restaurante/${CARD.id}`);
  expect(await screen.findByText('Vegano · Sin gluten')).toBeTruthy();
});

test('los cobros de antes se piden con «Ver más», y se dice si no caben en uno (R9B-02, R9B-04)', async () => {
  const settled = (n: number, netCents: number) => ({
    id: id(n),
    orders: 1,
    grossCents: 1000,
    commissionCents: 100,
    netCents,
    paid: true,
    createdAt: '2026-12-22T10:00:00.000Z',
  });
  const pending = { orders: 5000, netCents: 100_000 };
  const calls = mockServer({
    [`${VENUE}/settlements`]: [
      { pending, more: true, settlements: [settled(82, 900)], next: id(82) },
      { pending, settlements: [settled(81, 800)] },
    ],
  });
  await open(`/comida/liquidaciones/${CARD.id}`);
  expect(await screen.findByText(/Al cobrar estos, saldrán los siguientes/)).toBeTruthy();
  await press('Ver más');
  expect(await screen.findByText(/8,00/)).toBeTruthy();
  expect(screen.getByText(/9,00/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
  expect(calls).toHaveLength(2);
});

test('el ticket de un pedido cancelado lo dice, y no habla de cancelar ni de reclamar (R9A-08)', () => {
  const ticket = (status: 'cancelado' | 'entregado') =>
    orderTicket(
      {
        id: id(91),
        restaurantId: CARD.id,
        restaurantName: CARD.name,
        mode: 'recoger',
        status,
        items: [],
        address: '',
        instructions: '',
        contactless: false,
        subtotalCents: 1000,
        deliveryFeeCents: 0,
        totalCents: 1000,
        refundedCents: 0,
        acceptedAt: '2026-12-21T20:02:00.000Z',
        readyAt: '2026-12-21T20:22:00.000Z',
        etaAt: '2026-12-21T20:22:00.000Z',
        cancellation: { allowed: false, refundCents: 0 },
        issue: null,
        canReport: false,
        rejected: false,
        courier: null,
        groupId: null,
        createdAt: '2026-12-21T20:00:00.000Z',
      },
      { t: ((key: string) => key) as never, euros: String, date: String, allergenLine: () => '' },
    );
  expect(ticket('cancelado')).toContain('comida.status.cancelado');
  expect(ticket('cancelado')).not.toMatch(/ticketClaim|cancellation/);
  expect(ticket('entregado')).toMatch(/ticketClaim/);
  expect(ticket('entregado')).not.toContain('comida.status.cancelado');
});
