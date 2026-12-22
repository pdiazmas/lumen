import type { BankStatus, Card, MoneyRequest, Movement, Pot } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { maskIban, parseAmount } from '@/pillars/banco/money';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

// En las pruebas no hay módulo nativo: la clave de operación sale del generador de Node.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));

const LAIA = {
  accountId: '01900000-0000-7000-8000-000000000002',
  username: 'laiagiro',
  displayName: 'Laia Giró',
  verified: true,
};
const ACCOUNT: BankStatus = {
  verified: true,
  sandbox: true,
  account: {
    iban: 'ES1299990001001234564417',
    balanceCents: 24_860,
    weekDeltaCents: 3200,
    openedAt: '2026-12-01T10:00:00.000Z',
  },
};
const movement = (change: Partial<Movement> = {}): Movement => ({
  id: '01900000-0000-7000-8000-0000000003a1',
  kind: 'pago',
  amountCents: -1250,
  counterparty: LAIA,
  source: null,
  concept: 'Cena del viernes',
  reference: 'LUM-000003A1',
  at: '2026-12-20T19:10:00.000Z',
  ...change,
});
const TOPUP = movement({
  id: '01900000-0000-7000-8000-0000000003a2',
  kind: 'recarga',
  amountCents: 5000,
  counterparty: null,
  source: 'tarjeta',
  concept: '',
  reference: 'LUM-000003A2',
});
const request = (change: Partial<MoneyRequest> = {}): MoneyRequest => ({
  id: '01900000-0000-7000-8000-0000000003b1',
  person: LAIA,
  mine: false,
  amountCents: 300,
  concept: 'Café',
  status: 'pendiente',
  at: '2026-12-21T09:00:00.000Z',
  ...change,
});
const card = (change: Partial<Card> = {}): Card => ({
  id: '01900000-0000-7000-8000-0000000003c1',
  kind: 'virtual',
  status: 'activa',
  last4: '4417',
  expiry: '12/30',
  holder: 'MARTA SOLER',
  controls: {
    online: true,
    contactless: false,
    abroad: false,
    atm: false,
    monthlyLimitCents: 150_000,
    blockedCategories: [],
  },
  spentThisMonthCents: 1200,
  createdAt: '2026-12-21T09:00:00.000Z',
  ...change,
});
const CARD_PATH = `/v1/banco/cards/${card().id}`;
const pot = (change: Partial<Pot> = {}): Pot => ({
  id: '01900000-0000-7000-8000-0000000003d1',
  name: 'Viaje a Menorca',
  goalCents: 90_000,
  balanceCents: 62_000,
  createdAt: '2026-12-21T09:00:00.000Z',
  ...change,
});
const UUID = /^[0-9a-f-]{36}$/;
const NO_ACCOUNT = { account: null, verified: true, sandbox: true };
/** Las pantallas que recargan al volver piden dos veces al abrirse. */
const twice = <T,>(value: T) => [value, value];

beforeEach(signedIn);

describe('importes (regla de Banco: céntimos enteros)', () => {
  test('se leen con coma o punto y sin coma flotante', () => {
    expect(parseAmount('12,50')).toBe(1250);
    expect(parseAmount('12.5')).toBe(1250);
    expect(parseAmount(' 7 ')).toBe(700);
    expect(parseAmount('0,07')).toBe(7);
    expect(parseAmount('19,99')).toBe(1999);
    for (const wrong of ['', '0', 'abc', '1,234', '-5', '10001', '1e3']) {
      expect(parseAmount(wrong)).toBeNull();
    }
    expect(maskIban('ES1299990001001234564417')).toBe('ES12 •••• 4417');
  });
});

describe('Abrir la cuenta (BAN-01)', () => {
  test('sin identidad verificada lleva a verificarla', async () => {
    mockServer({ '/v1/banco/account': [{ account: null, verified: false, sandbox: true }] });
    await renderRouter(routes(), { initialUrl: '/banco' });
    expect(await screen.findByText(/primero tienes que verificar/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar mi identidad' })).toBeTruthy();
    expect(screen.queryByLabelText('Dirección fiscal')).toBeNull();
  });

  test('con dirección, situación laboral y contrato aceptado se abre', async () => {
    const calls = mockServer({
      '/v1/banco/account': [NO_ACCOUNT, ACCOUNT.account, ACCOUNT, ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco' });
    await fireEvent.changeText(
      await screen.findByLabelText('Dirección fiscal'),
      'Carrer Major 1, Lleida',
    );
    await fireEvent.press(screen.getByText('Autónomo'));
    await fireEvent.press(screen.getByText(/Acepto el contrato/));
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir cuenta' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        address: 'Carrer Major 1, Lleida',
        employment: 'autonomo',
        acceptTerms: true,
      }),
    );
    expect(await screen.findByText('Saldo disponible')).toBeTruthy();
  });
});

describe('Portada y movimientos (BAN-02)', () => {
  test('enseña saldo, IBAN oculto, movimientos y las peticiones pendientes', async () => {
    mockServer({
      '/v1/banco/account': twice(ACCOUNT),
      '/v1/banco/movements': twice({ movements: [movement(), TOPUP], next: null }),
      '/v1/banco/requests': twice({ requests: [request()] }),
    });
    await renderRouter(routes(), { initialUrl: '/banco' });
    expect(await screen.findByText('248,60 €')).toBeTruthy();
    expect(screen.getByText('ES12 •••• 4417')).toBeTruthy();
    expect(screen.getByText('+32,00 € esta semana')).toBeTruthy();
    expect(await screen.findByText('Enviado a Laia Giró')).toBeTruthy();
    expect(screen.getByText('−12,50 €')).toBeTruthy();
    expect(screen.getByText('Recarga con tarjeta')).toBeTruthy();
    expect(screen.getByText('+50,00 €')).toBeTruthy();
    expect(screen.getByText('Laia Giró te pide 3,00 €')).toBeTruthy();
    expect(screen.getByText('Café')).toBeTruthy();
  });

  test('la lista se filtra y el detalle enseña la referencia', async () => {
    const calls = mockServer({
      '/v1/banco/movements': [
        { movements: [movement(), TOPUP], next: null },
        { movements: [TOPUP], next: null },
      ],
      [`/v1/banco/movements/${TOPUP.id}`]: [TOPUP],
    });
    await renderRouter(routes(), { initialUrl: '/banco/movimientos' });
    expect(await screen.findByText('Diciembre de 2026')).toBeTruthy();
    await fireEvent.press(screen.getByText('Ingresos'));
    await waitFor(() => expect(screen.queryByText('Enviado a Laia Giró')).toBeNull());
    expect(calls.at(-1)?.query).toBe('?filter=ingresos');
    await fireEvent.press(screen.getByText('Recarga con tarjeta'));
    expect(await screen.findByText('LUM-000003A2')).toBeTruthy();
    expect(screen.getByText('Completado')).toBeTruthy();
  });
});

describe('Recargar (BAN-11)', () => {
  test('pide confirmar en la hoja de pago y manda una clave de operación', async () => {
    const calls = mockServer({ '/v1/banco/topups': [TOPUP] });
    await renderRouter(routes(), { initialUrl: '/banco/recargar' });
    await fireEvent.press(await screen.findByText('100,00 €'));
    await fireEvent.press(screen.getByText('Monedero del móvil'));
    await fireEvent.press(screen.getByRole('button', { name: 'Recargar 100,00 €' }));
    expect(screen.getByText('Confirmar recarga')).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/banco/topups')).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/banco/topups')?.body).toEqual({
        amountCents: 10_000,
        source: 'monedero',
        idempotencyKey: expect.stringMatching(UUID),
      }),
    );
    expect(await screen.findByText('Ya tienes 50,00 € más en tu cuenta.')).toBeTruthy();
  });
});

describe('Enviar y pedir dinero (BAN-09)', () => {
  const payee = () => ({
    [`/v1/banco/payees/${LAIA.accountId}`]: [{ person: LAIA, firstTime: true }],
  });

  test('se busca por @usuario y se elige a quién enviar', async () => {
    const calls = mockServer({
      '/v1/banco/payees': [
        { recent: [], results: [] },
        { recent: [], results: [LAIA] },
      ],
      ...payee(),
      '/v1/banco/account': [ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco/enviar' });
    expect(await screen.findByText(/Busca a alguien/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Buscar por @usuario'), '@Laia');
    await fireEvent.press(await screen.findByText('Laia Giró'));
    expect(calls.find((c) => c.query)?.query).toBe('?q=laia');
    expect(await screen.findByText('Enviar a Laia')).toBeTruthy();
    expect(screen.getByText('Disponible: 248,60 €')).toBeTruthy();
  });

  test('enviar avisa de la primera vez y no paga hasta confirmar', async () => {
    const calls = mockServer({
      ...payee(),
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/payments': [movement()],
    });
    await renderRouter(routes(), { initialUrl: `/banco/importe?para=${LAIA.accountId}` });
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '12,50');
    await fireEvent.changeText(screen.getByLabelText('Concepto'), 'Cena del viernes');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.getByText(/primera vez que pagas a esta persona/)).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/banco/payments')).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/banco/payments')?.body).toEqual({
        to: LAIA.accountId,
        amountCents: 1250,
        concept: 'Cena del viernes',
        idempotencyKey: expect.stringMatching(UUID),
      }),
    );
    expect(await screen.findByText('12,50 € enviados a Laia')).toBeTruthy();
    expect(screen.getByText('LUM-000003A1')).toBeTruthy();
  });

  test('avisa de que no hay saldo al escribir el importe, sin llegar a confirmar', async () => {
    mockServer({ ...payee(), '/v1/banco/account': [ACCOUNT] });
    await renderRouter(routes(), { initialUrl: `/banco/importe?para=${LAIA.accountId}` });
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '500');
    expect(screen.getByText('No tienes saldo suficiente.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.queryByText('Confirmar pago')).toBeNull();
  });

  test('pedir no pasa por la hoja de pago: decide la otra persona', async () => {
    const calls = mockServer({
      ...payee(),
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/requests': [request({ mine: true })],
    });
    await renderRouter(routes(), {
      initialUrl: `/banco/importe?para=${LAIA.accountId}&modo=pedir`,
    });
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '3');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar petición' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/banco/requests')?.body).toEqual({
        from: LAIA.accountId,
        amountCents: 300,
        concept: '',
      }),
    );
    expect(await screen.findByText('Has pedido 3,00 € a Laia')).toBeTruthy();
  });

  test('una petición recibida se paga desde la hoja de pago o se rechaza', async () => {
    const mine = request({ id: '01900000-0000-7000-8000-0000000003b2', mine: true });
    const list = { requests: [request(), mine] };
    const calls = mockServer({
      '/v1/banco/requests': [list, list, list, list, list],
      [`/v1/banco/requests/${request().id}/pay`]: [movement()],
    });
    await renderRouter(routes(), { initialUrl: '/banco/peticiones' });
    expect(await screen.findByText('Laia Giró te pide 3,00 €')).toBeTruthy();
    expect(screen.getByText('Has pedido 3,00 € a Laia Giró')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/pay'))?.body).toEqual({
        idempotencyKey: expect.stringMatching(UUID),
      }),
    );
    // Rechazar y retirar piden confirmación en una hoja.
    const confirm = async (name: string) => {
      await fireEvent.press(screen.getByRole('button', { name }));
      await fireEvent.press(screen.getAllByRole('button', { name }).at(-1)!);
    };
    await confirm('Rechazar');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/decline'))).toBe(true));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retirar' })).toHaveLength(1));
    await confirm('Retirar');
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/banco/requests/${mine.id}`)).toBe(true),
    );
  });
});

describe('Tarjetas (BAN-03 a BAN-06, BAN-42)', () => {
  test('la lista enseña las tarjetas y deja crear una desechable y pedir la física', async () => {
    const disposable = card({ id: '01900000-0000-7000-8000-0000000003c2', kind: 'desechable' });
    const calls = mockServer({
      '/v1/banco/cards': [...twice({ cards: [card()] }), disposable, { cards: [card()] }],
      [`/v1/banco/cards/${disposable.id}`]: [disposable],
      '/v1/banco/account': [ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco/tarjetas' });
    expect(await screen.findByText('Virtual •••• 4417')).toBeTruthy();
    expect(screen.getByText('MARTA SOLER')).toBeTruthy();
    expect(screen.queryByText('Tarjeta virtual')).toBeNull();
    expect(screen.getByRole('button', { name: 'Pedir tarjeta física' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() => expect(calls.find((c) => c.body)?.body).toEqual({ kind: 'desechable' }));
    expect(await screen.findByText('Tarjeta desechable')).toBeTruthy();
  });

  test('congelar, cambiar controles y ver los datos, que se ocultan al pulsar otra vez', async () => {
    const calls = mockServer({
      [CARD_PATH]: [
        card(),
        card({ status: 'congelada' }),
        card({ controls: { ...card().controls, abroad: true } }),
        card({ controls: { ...card().controls, blockedCategories: ['juego'] } }),
      ],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/details`]: [{ pan: '9999991234564417', expiry: '12/30', cvv: '123' }],
    });
    const sent = () => calls.filter((c) => c.path === CARD_PATH && c.body).map((c) => c.body);
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    expect(await screen.findByText('Gastado este mes: 12,00 € de 1500,00 €')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Congelar' }));
    expect(await screen.findByRole('button', { name: 'Descongelar' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('switch', { name: 'Pagos en el extranjero' }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    await fireEvent.press(screen.getByRole('switch', { name: 'Juego y apuestas' }));
    await waitFor(() =>
      expect(sent()).toEqual([
        { frozen: true },
        { controls: { abroad: true } },
        { controls: { blockedCategories: ['juego'] } },
      ]),
    );
    expect(screen.queryByText('9999 9912 3456 4417')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver datos' }));
    expect(await screen.findByText('9999 9912 3456 4417')).toBeTruthy();
    expect(screen.getByText('123')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ocultar' }));
    expect(screen.queryByText('9999 9912 3456 4417')).toBeNull();
  });

  test('la compra simulada manda los controles elegidos y enseña el rechazo', async () => {
    const calls = mockServer({
      [CARD_PATH]: [card(), card()],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/purchases`]: [
        serverFailure(402, 'CARD_DECLINED'),
        movement({ kind: 'tarjeta', counterparty: null, amountCents: -1200 }),
      ],
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Simular una compra' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'En el extranjero' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 12,00 €' }));
    expect(await screen.findByText(/ha rechazado el pago/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('switch', { name: 'En el extranjero' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 12,00 €' }));
    expect(await screen.findByText('Compra aceptada: 12,00 €')).toBeTruthy();
    const [first, second] = calls.filter((c) => c.path.endsWith('/purchases')).map((c) => c.body);
    expect(first).toMatchObject({ amountCents: 1200, channel: 'online', abroad: true });
    expect(second).toMatchObject({ abroad: false, category: null });
    expect((second as { idempotencyKey: string }).idempotencyKey).not.toBe(
      (first as { idempotencyKey: string }).idempotencyKey,
    );
  });

  test('la tarjeta física se pide con nombre y dirección y se activa al llegar', async () => {
    const physical = card({ kind: 'fisica', status: 'pedida' });
    const calls = mockServer({
      '/v1/banco/cards/physical': [physical],
      [CARD_PATH]: [physical],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/activation`]: [card({ kind: 'fisica' })],
    });
    await renderRouter(routes(), { initialUrl: '/banco/tarjeta-fisica' });
    await fireEvent.changeText(await screen.findByLabelText('Nombre en la tarjeta'), 'Marta Soler');
    await fireEvent.changeText(screen.getByLabelText('Dirección de envío'), 'Carrer Major 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir tarjeta' }));
    expect(await screen.findByText(/Actívala cuando llegue/)).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      nameOnCard: 'Marta Soler',
      address: 'Carrer Major 1',
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    expect(screen.queryByRole('button', { name: 'Congelar' })).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: 'Ya la tengo' }));
    expect(await screen.findByRole('button', { name: 'Congelar' })).toBeTruthy();
  });
});

describe('Huchas (BAN-13)', () => {
  test('enseña lo ahorrado y crea una hucha con objetivo', async () => {
    const created = pot({ id: '01900000-0000-7000-8000-0000000003d2', name: 'Piso' });
    const calls = mockServer({
      '/v1/banco/pots': [
        ...twice({ pots: [pot()], totalCents: 62_000 }),
        created,
        ...twice({ pots: [pot(), created], totalCents: 62_000 }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/banco/huchas' });
    expect(await screen.findByText('Viaje a Menorca')).toBeTruthy();
    expect(screen.getByText('620,00 € de 900,00 €')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Nueva hucha' }));
    await fireEvent.changeText(screen.getByLabelText('Nombre'), 'Piso');
    await fireEvent.changeText(screen.getByLabelText('Objetivo (opcional)'), '600');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear hucha' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({ name: 'Piso', goalCents: 60_000 }),
    );
  });

  test('añadir dinero manda una clave de operación y actualiza la hucha', async () => {
    const calls = mockServer({
      '/v1/banco/pots': [{ pots: [pot()], totalCents: 62_000 }],
      [`/v1/banco/pots/${pot().id}/deposits`]: [pot({ balanceCents: 64_000 })],
    });
    await renderRouter(routes(), { initialUrl: `/banco/hucha/${pot().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir dinero' }));
    await fireEvent.changeText(screen.getByLabelText('Importe'), '20');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir 20,00 €' }));
    expect(await screen.findByText('640,00 € de 900,00 €')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      amountCents: 2000,
      idempotencyKey: expect.stringMatching(UUID),
    });
  });
});
