import type { Order, Restaurant } from '@lumen/contracts';
import { fireEvent, renderRouter, screen } from '@/testing/render';
import {
  dropOrdered,
  joinGroup,
  priceCart,
  repeatOrder,
  resetCart,
  setDelivery,
  setLine,
  useCart,
} from '@/pillars/comida/cartStore';
import { CARD } from '@/testing/comidaFixtures';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

/** Carrito, pago y reclamaciones: reglas que se podían quitar sin que fallara nada (ronda 5). */

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const dish = (tail: string, name: string, priceCents: number) => ({
  id: id(tail),
  name,
  description: '',
  priceCents,
  allergens: [],
  traces: [],
  diets: [],
});
const STEW = dish('004b1', 'Fricandó', 1450);
const FLAN = dish('004b2', 'Flan', 890);
const RESTAURANT: Restaurant = {
  ...CARD,
  description: '',
  address: 'Carrer Major 12, Lleida',
  sections: [{ name: 'Platos', dishes: [STEW, FLAN] }],
};
const HOME = 'Carrer Nou 3, 2n 1a';
const HOST = 'Plaça Sant Joan 3';
const GROUP = {
  id: id('005a1'),
  restaurantId: CARD.id,
  restaurantName: CARD.name,
  mode: 'domicilio' as const,
  address: HOST,
  open: true,
  host: false,
  feePending: true,
  parts: [],
};
const line = (item: typeof STEW, quantity: number) => ({
  dishId: item.id,
  name: item.name,
  quantity,
  note: '',
});
const order = (change: Partial<Order> = {}): Order => ({
  id: id('004c1'),
  restaurantId: CARD.id,
  restaurantName: CARD.name,
  mode: 'domicilio',
  status: 'recibido',
  items: [STEW, FLAN].map((item, i) => ({
    name: item.name,
    quantity: i ? 1 : 2,
    unitPriceCents: item.priceCents,
    note: '',
    dishId: item.id,
  })),
  address: HOST,
  instructions: '',
  contactless: false,
  subtotalCents: 3790,
  deliveryFeeCents: 190,
  totalCents: 3980,
  refundedCents: 0,
  acceptedAt: '2026-12-21T20:02:00.000Z',
  readyAt: '2026-12-21T20:22:00.000Z',
  etaAt: '2026-12-21T20:37:00.000Z',
  cancellation: { allowed: true, refundCents: 3980 },
  issue: null,
  canReport: false,
  rejected: false,
  courier: null,
  groupId: null,
  createdAt: '2026-12-21T20:00:00.000Z',
  ...change,
});
const VENUE_PATH = `/v1/comida/restaurants/${CARD.id}`;
const GROUP_PATH = `/v1/comida/groups/${GROUP.id}`;
const many = <T,>(value: T) => [value, value, value, value];

const openCart = async (responses: Record<string, unknown[]> = {}) => {
  const calls = mockServer({
    [VENUE_PATH]: many(RESTAURANT),
    '/v1/comida/addresses': many({ addresses: [] }),
    ...responses,
  });
  await renderRouter(routes(), { initialUrl: '/comida/carrito' });
  await screen.findByText('Fricandó');
  return calls;
};
const openOrder = async (shown: Order) => {
  mockServer({ [`/v1/comida/orders/${shown.id}`]: many(shown) });
  await renderRouter(routes(), { initialUrl: `/comida/pedido/${shown.id}` });
};

beforeEach(() => {
  signedIn();
  resetCart();
});

describe('carrito', () => {
  test('A01: pedir en otro restaurante saca el carrito del grupo', () => {
    joinGroup(GROUP);
    setLine(CARD.id, line(STEW, 1));
    expect(useCart.getState().groupId).toBe(GROUP.id);
    setLine(id('004a2'), line(FLAN, 1));
    expect(useCart.getState().groupId).toBeNull();
  });

  test('A02: repetir la parte de un grupo no se lleva la dirección de quien lo abrió (USO-01)', () => {
    setDelivery({ address: HOME });
    repeatOrder(order({ groupId: GROUP.id }));
    expect(useCart.getState()).toMatchObject({ groupId: null, delivery: { address: HOME } });
  });

  test('A13: lo ya pedido en un restaurante no quita nada del carrito de otro', () => {
    setLine(id('004a2'), line(STEW, 2));
    dropOrdered(order());
    expect(useCart.getState().lines).toHaveLength(1);
  });

  test('A17: un plato que se cae de la carta se dice', () => {
    setLine(CARD.id, line(STEW, 1));
    setLine(CARD.id, { ...line(FLAN, 1), dishId: id('004bf'), name: 'Retirado' });
    expect(priceCart(useCart.getState(), RESTAURANT).gone).toEqual(['Retirado']);
  });
});

describe('pagar', () => {
  test('A03: a domicilio y sin dirección no se puede pagar', async () => {
    setLine(CARD.id, line(STEW, 1));
    await openCart();
    await fireEvent.press(screen.getByRole('button', { name: 'Falta la dirección de entrega' }));
    expect(screen.queryByRole('button', { name: 'Pagar ahora' })).toBeNull();
  });

  test('A04: con el grupo cerrado no se puede pagar', async () => {
    joinGroup(GROUP);
    setLine(CARD.id, line(STEW, 1));
    await openCart({ [GROUP_PATH]: many({ ...GROUP, open: false }) });
    await fireEvent.press(await screen.findByRole('button', { name: /^Pagar / }));
    expect(screen.queryByRole('button', { name: 'Pagar ahora' })).toBeNull();
  });

  test('A07, A14: en un grupo se dice qué pasa con el envío, y si otra parte lo paga se recalcula', async () => {
    joinGroup(GROUP);
    setLine(CARD.id, line(STEW, 1));
    const paid = { ...GROUP, feePending: false };
    await openCart({
      [GROUP_PATH]: [GROUP, paid, paid],
      '/v1/comida/orders': [serverFailure(409, 'CONFLICT')],
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Pagar 16,40 €' }));
    expect(screen.getByText(/salvo el envío si queda alguien más en el grupo/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar ahora' }));
    // La hoja de pago, que tapa lo demás, enseña ya el total sin envío.
    expect(await screen.findByText(/^14,50\s€$/)).toBeTruthy();
    expect(screen.queryByText(/^16,40\s€$/)).toBeNull();
  });

  test('repetir un pedido cuya dirección ya se borró deja la del carrito (R5A-02)', () => {
    setDelivery({ address: HOME });
    repeatOrder(order({ address: '' }));
    expect(useCart.getState().delivery.address).toBe(HOME);
  });

  test('A16: la dirección guardada no pisa la que ya está escrita', async () => {
    setLine(CARD.id, line(STEW, 1));
    setDelivery({ address: 'Casa de Pol, Carrer Nou 9' });
    const saved = {
      id: id('004d1'),
      label: 'Casa',
      line: HOME,
      instructions: '',
      contactless: true,
    };
    await openCart({ '/v1/comida/addresses': many({ addresses: [saved] }) });
    await screen.findByText('Casa');
    expect(screen.getByDisplayValue('Casa de Pol, Carrer Nou 9')).toBeTruthy();
  });
});

describe('cancelar y reclamar', () => {
  const none = { allowed: false, refundCents: 0 };

  test('mientras se puede reclamar se dice hasta cuándo, y después a quién acudir (R5A-07)', async () => {
    await openOrder(order({ status: 'entregado', canReport: true, cancellation: none }));
    // Se entregó el 21 a las 21:37 de Madrid.
    expect(await screen.findByText(/^Puedes reclamar aquí hasta el 22 dic 2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Escribir a Ayuda' })).toBeNull();
  });

  test('pasado el plazo, la ficha del pedido lleva a Ayuda (R5A-07)', async () => {
    const etaAt = '2026-01-10T12:00:00.000Z';
    await openOrder(order({ status: 'entregado', cancellation: none, etaAt }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Escribir a Ayuda' }));
    expect(screen).toHavePathname('/ayuda/nuevo');
  });

  test('A09: quien paga el envío del grupo sabe por qué no lo recupera', async () => {
    const mine = order({
      groupId: GROUP.id,
      cancellation: { allowed: true, refundCents: 3790 },
    });
    await openOrder(mine);
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    expect(screen.getByText(/es el del resto del grupo/)).toBeTruthy();
  });

  test('A10, A11: solo una parte pequeña se promete al momento', async () => {
    await openOrder(order({ status: 'entregado', canReport: true, cancellation: none }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Tengo un problema con el pedido' }),
    );
    const flan = await screen.findByRole('button', { name: '1 × Flan' });
    const stew = screen.getByRole('button', { name: '2 × Fricandó' });
    await fireEvent.press(flan);
    expect(screen.getByText(/^Son 8,90\s€\. Te los devolvemos al momento/)).toBeTruthy();
    // Una parte, pero cara.
    await fireEvent.press(flan);
    await fireEvent.press(stew);
    expect(screen.getByText(/^Pides que te devuelvan 29,00\s€/)).toBeTruthy();
  });

  test('A11: reclamar todos los platos se revisa aunque cueste poco', async () => {
    const [, flan] = order().items;
    await openOrder(
      order({ status: 'entregado', canReport: true, cancellation: none, items: [flan!] }),
    );
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Tengo un problema con el pedido' }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: '1 × Flan' }));
    expect(screen.getByText(/^Pides que te devuelvan 8,90\s€/)).toBeTruthy();
  });
});
