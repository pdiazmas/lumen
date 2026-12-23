import type { BankStatus, Card, MoneyRequest, Movement, Pot } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { maskIban, monthsAgo, parseAmount } from '@/pillars/banco/money';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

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

describe('Transferir a un IBAN (BAN-10)', () => {
  const IBAN = 'ES7999990001861234567890';

  test('un beneficiario reciente rellena los datos y la hoja de pago repite a quién va', async () => {
    const sent = movement({
      kind: 'transferencia',
      counterparty: null,
      concept: 'Comunidad de vecinos',
      amountCents: -4000,
    });
    const calls = mockServer({
      '/v1/banco/beneficiaries': [
        { beneficiaries: [{ iban: IBAN, name: 'Comunidad de vecinos' }] },
      ],
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/transfers': [serverFailure(402, 'INSUFFICIENT_FUNDS'), sent],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir' });
    const next = () => screen.getByRole('button', { name: 'Continuar' });
    await fireEvent.press(await screen.findByText('Comunidad de vecinos'));
    // Sin importe no se continúa.
    await fireEvent.press(next());
    expect(screen.queryByText('Confirmar transferencia')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Importe'), '40');
    await fireEvent.changeText(screen.getByLabelText('Concepto'), 'Derrama');
    await fireEvent.press(next());
    expect(await screen.findByText('Confirmar transferencia')).toBeTruthy();
    expect(screen.getByText('ES79 9999 0001 8612 3456 7890')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText('No tienes saldo suficiente.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText(/^40,00\s€ para Comunidad de vecinos$/)).toBeTruthy();
    const bodies = calls.filter((c) => c.path === '/v1/banco/transfers').map((c) => c.body);
    expect(bodies[0]).toEqual({
      iban: IBAN,
      beneficiary: 'Comunidad de vecinos',
      amountCents: 4000,
      concept: 'Derrama',
      instant: true,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    // Reintentar repite la clave: no se envía dos veces.
    expect(bodies[1]).toEqual(bodies[0]);
  });

  test('con un IBAN que no lo parece no se continúa', async () => {
    mockServer({
      '/v1/banco/beneficiaries': [{ beneficiaries: [] }],
      '/v1/banco/account': [ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir' });
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '10');
    await fireEvent.changeText(screen.getByLabelText('Nombre del beneficiario'), 'Casero');
    await fireEvent.changeText(screen.getByLabelText('IBAN'), '1234');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.queryByText('Confirmar transferencia')).toBeNull();
  });
});

describe('Bloquear comercios (BAN-07)', () => {
  const charge = movement({
    kind: 'tarjeta',
    counterparty: null,
    concept: 'Gimnasio Ponent',
    amountCents: -2990,
  });

  test('un pago con tarjeta se bloquea desde su detalle, tras confirmarlo', async () => {
    const calls = mockServer({
      [`/v1/banco/movements/${charge.id}`]: [charge],
      '/v1/banco/blocked-merchants': [null],
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${charge.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Bloquear este comercio' }));
    expect(calls.some((c) => c.body)).toBe(false);
    expect(await screen.findByText(/próximos cobros de Gimnasio Ponent/)).toBeTruthy();
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Bloquear este comercio' }).at(-1)!,
    );
    expect(await screen.findByText(/Gimnasio Ponent está bloqueado/)).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ merchant: 'Gimnasio Ponent' });
  });

  test('la lista deja desbloquear', async () => {
    const calls = mockServer({
      '/v1/banco/blocked-merchants': [
        { merchants: [{ merchant: 'Gimnasio Ponent', since: '2026-12-22T10:00:00.000Z' }] },
        { merchants: [] },
      ],
      '/v1/banco/blocked-merchants/removal': [null],
    });
    await renderRouter(routes(), { initialUrl: '/banco/comercios' });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Desbloquear Gimnasio Ponent' }),
    );
    expect(await screen.findByText('No has bloqueado ningún comercio')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/removal'))?.body).toEqual({
      merchant: 'Gimnasio Ponent',
    });
  });
});

describe('Dividir gastos (BAN-12)', () => {
  const split = {
    id: '01900000-0000-7000-8000-0000000003d1',
    concept: 'Cena de Navidad',
    totalCents: 9000,
    shareCents: 4500,
    shares: [{ person: LAIA, status: 'pendiente' }],
    at: '2026-12-22T21:00:00.000Z',
  };

  test('se elige con quién y se pide a cada persona su parte', async () => {
    const calls = mockServer({
      '/v1/banco/payees': [{ recent: [LAIA], results: [] }],
      '/v1/banco/splits': [split],
    });
    await renderRouter(routes(), { initialUrl: '/banco/dividir' });
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '90');
    await fireEvent.changeText(screen.getByLabelText('Concepto'), 'Cena de Navidad');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Laia Giró' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Pedir 45,00\s€ a cada persona$/ }));
    expect(await screen.findByText(/^Has pedido 45,00\s€ a 1 persona$/)).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      totalCents: 9000,
      concept: 'Cena de Navidad',
      people: [LAIA.accountId],
    });
  });

  test('desde un chat llega con la persona ya elegida (CIT-27)', async () => {
    mockServer({
      '/v1/banco/payees': [{ recent: [], results: [] }],
      [`/v1/banco/payees/${LAIA.accountId}`]: [{ person: LAIA, firstTime: false }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/dividir?con=${LAIA.accountId}` });
    const box = await screen.findByRole('checkbox', { name: 'Laia Giró' });
    expect(box.props.accessibilityState.checked).toBe(true);
  });

  test('la lista dice quién ha pagado ya', async () => {
    mockServer({
      '/v1/banco/splits': [
        { splits: [{ ...split, shares: [{ person: LAIA, status: 'pagada' }] }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/banco/divididos' });
    expect(await screen.findByText('Cena de Navidad')).toBeTruthy();
    expect(screen.getByText('Ha pagado 1 de 1 persona')).toBeTruthy();
    expect(screen.getByText('Pagada')).toBeTruthy();
  });

  test('un gasto se divide desde su detalle, con el importe ya puesto', async () => {
    mockServer({
      [`/v1/banco/movements/${movement().id}`]: [movement()],
      '/v1/banco/payees': [{ recent: [], results: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${movement().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Dividir este gasto' }));
    expect((await screen.findByLabelText('Importe')).props.value).toBe('12,5');
    expect(screen.getByLabelText('Concepto').props.value).toBe('Cena del viernes');
  });
});

describe('Resumen, presupuesto, extracto y comisiones (BAN-20, BAN-35, BAN-45)', () => {
  const summary = {
    month: monthsAgo(0),
    spentCents: 42_000,
    receivedCents: 120_000,
    byKind: [
      { kind: 'compra', cents: 30_000 },
      { kind: 'pago', cents: 12_000 },
    ],
    budgetCents: 50_000,
  };

  test('enseña lo gastado por tipo y avisa al acercarse al presupuesto', async () => {
    mockServer({ '/v1/banco/summary': [summary] });
    await renderRouter(routes(), { initialUrl: '/banco/resumen' });
    expect(await screen.findByText(/^420,00\s€$/)).toBeTruthy();
    expect(screen.getByText(/^Recibido: 1\.?200,00\s€$/)).toBeTruthy();
    expect(screen.getByText(/^420,00\s€ de 500,00\s€$/)).toBeTruthy();
    expect(screen.getByText('Te acercas a tu presupuesto')).toBeTruthy();
    expect(screen.getByText('Compra')).toBeTruthy();
  });

  test('el presupuesto se pone desde el resumen', async () => {
    const calls = mockServer({
      '/v1/banco/summary': [
        { ...summary, budgetCents: null },
        { ...summary, budgetCents: 60_000 },
      ],
      '/v1/banco/budget': [null],
    });
    await renderRouter(routes(), { initialUrl: '/banco/resumen' });
    await fireEvent.press(await screen.findByText('Poner un presupuesto'));
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '600');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar presupuesto' }));
    expect(await screen.findByText(/^420,00\s€ de 600,00\s€$/)).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/banco/budget')?.body).toEqual({ limitCents: 60_000 });
  });

  test('el extracto enseña los saldos y los movimientos del mes', async () => {
    const calls = mockServer({
      '/v1/banco/statement': [
        {
          month: '2026-11',
          iban: ACCOUNT.account!.iban,
          openingCents: 10_000,
          closingCents: 13_750,
          movements: [TOPUP, movement()],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/banco/extracto?mes=2026-11' });
    expect(await screen.findByText('noviembre de 2026')).toBeTruthy();
    expect(screen.getByText(/^137,50\s€$/)).toBeTruthy();
    expect(screen.getByText('Enviado a Laia Giró')).toBeTruthy();
    expect(calls[0]?.query).toBe('?month=2026-11');
  });

  test('las comisiones dicen que todo es de prueba y quién guardará el dinero', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/banco/comisiones' });
    expect(await screen.findByText('Transferencia inmediata')).toBeTruthy();
    expect(screen.getByText(/banco de prueba/)).toBeTruthy();
  });
});

describe('Pagos programados, suscripciones, reclamaciones y cashback (BAN-40, BAN-08, BAN-33, BAN-21)', () => {
  const scheduled = {
    id: '01900000-0000-7000-8000-0000000003e1',
    person: LAIA,
    amountCents: 45_000,
    concept: 'Alquiler',
    every: 'mensual',
    nextOn: '2027-01-05',
    lastFailed: true,
  };
  const charge = movement({
    kind: 'tarjeta',
    counterparty: null,
    concept: 'Cinema Plus',
    amountCents: -899,
  });

  test('los programados dicen cuándo toca y si falló el último, y cancelar pide confirmación', async () => {
    const calls = mockServer({
      '/v1/banco/scheduled': [{ scheduled: [scheduled] }, { scheduled: [] }],
      [`/v1/banco/scheduled/${scheduled.id}`]: [null],
    });
    await renderRouter(routes(), { initialUrl: '/banco/programados' });
    expect(await screen.findByText(/450,00\s€ · Laia Giró/)).toBeTruthy();
    expect(screen.getByText(/Cada mes · Próximo: 5 ene 2027/)).toBeTruthy();
    expect(screen.getByText('No se pudo cobrar')).toBeTruthy();
    const cancel = 'Cancelar el pago programado a Laia Giró';
    await fireEvent.press(screen.getByRole('button', { name: cancel }));
    expect(calls).toHaveLength(1);
    await fireEvent.press(screen.getAllByRole('button', { name: cancel }).at(-1)!);
    expect(await screen.findByText('No tienes pagos programados')).toBeTruthy();
  });

  test('programar pide importe, ritmo y fecha, y se confirma en la hoja de pago', async () => {
    const calls = mockServer({
      [`/v1/banco/payees/${LAIA.accountId}`]: [{ person: LAIA, firstTime: false }],
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/scheduled': [scheduled, { scheduled: [scheduled] }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/programar?para=${LAIA.accountId}` });
    await fireEvent.changeText(await screen.findByLabelText('Importe'), '450');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    // Sin fecha no se continúa.
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Primer pago'), '05012027');
    await fireEvent.press(screen.getByRole('button', { name: 'Cada semana' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        to: LAIA.accountId,
        amountCents: 45_000,
        concept: '',
        every: 'semanal',
        startsOn: '2027-01-05',
      }),
    );
  });

  test('las suscripciones enseñan el coste al año y bloquean el comercio', async () => {
    const sub = {
      merchant: 'Cinema Plus',
      amountCents: 899,
      every: 'mensual',
      lastAt: '2026-12-20T10:00:00.000Z',
      nextOn: '2027-01-19',
      yearlyCents: 10_788,
      blocked: false,
    };
    const calls = mockServer({
      '/v1/banco/subscriptions': [
        { subscriptions: [sub], yearlyCents: 10_788 },
        { subscriptions: [{ ...sub, blocked: true }], yearlyCents: 0 },
      ],
      '/v1/banco/blocked-merchants': [null],
    });
    await renderRouter(routes(), { initialUrl: '/banco/suscripciones' });
    expect(await screen.findByText(/107,88\s€/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /próximos cobros de Cinema Plus/ }));
    expect(await screen.findByText('Bloqueada')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ merchant: 'Cinema Plus' });
  });

  test('un cargo con tarjeta se reclama desde su detalle eligiendo el motivo', async () => {
    const calls = mockServer({
      [`/v1/banco/movements/${charge.id}`]: [charge],
      [`/v1/banco/movements/${charge.id}/dispute`]: [
        {
          id: '01900000-0000-7000-8000-0000000003e2',
          movementId: charge.id,
          merchant: 'Cinema Plus',
          amountCents: 899,
          reason: 'duplicado',
          status: 'abierta',
          at: '2026-12-22T21:00:00.000Z',
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${charge.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Reclamar este cargo' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar reclamación' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(screen.getByText('Me lo han cobrado dos veces'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar reclamación' }));
    expect(await screen.findByText(/Reclamación enviada/)).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ reason: 'duplicado', details: '' });
  });

  test('el cashback pendiente se pasa a la cuenta con una clave de operación', async () => {
    const calls = mockServer({
      '/v1/banco/cashback': [
        { pendingCents: 50, earnedCents: 120 },
        { pendingCents: 0, earnedCents: 170 },
      ],
      '/v1/banco/cashback/claim': [movement({ kind: 'cashback', amountCents: 50, concept: '' })],
    });
    await renderRouter(routes(), { initialUrl: '/banco/cashback' });
    await fireEvent.press(await screen.findByRole('button', { name: /Pasar 0,50\s€ a mi cuenta/ }));
    expect(await screen.findByText(/1,70\s€/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pasar/ })).toBeNull();
    expect(calls.find((c) => c.body)?.body).toEqual({
      idempotencyKey: expect.stringMatching(UUID),
    });
  });
});

describe('Seguridad de la cuenta (BAN-31, BAN-32)', () => {
  const HELD = { heldUntil: '2026-12-22T21:30:00.000Z', staffCallSince: null };
  const FREE = { heldUntil: null, staffCallSince: null };

  test('con los envíos parados la portada lo avisa y «He sido yo» los reanuda', async () => {
    const calls = mockServer({
      '/v1/banco/account': twice(ACCOUNT),
      '/v1/banco/security': [HELD, FREE],
    });
    await renderRouter(routes(), { initialUrl: '/banco' });
    expect(await screen.findByText('Hemos parado tus envíos')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'He sido yo' }));
    await waitFor(() => expect(screen.queryByText('Hemos parado tus envíos')).toBeNull());
    expect(calls.some((c) => c.path === '/v1/banco/security/release')).toBe(true);
  });

  test.each([
    [FREE, 'Nadie de LUMEN te está llamando'],
    [{ ...FREE, staffCallSince: '2026-12-22T21:00:00.000Z' }, 'Sí, te estamos llamando'],
  ])(
    '«¿Te llama LUMEN?» dice si la llamada es del equipo o una suplantación',
    async (state, title) => {
      mockServer({ '/v1/banco/security': [state] });
      await renderRouter(routes(), { initialUrl: '/banco/llamada' });
      expect(await screen.findByText(title)).toBeTruthy();
    },
  );
});

describe('Recibos domiciliados (BAN-39)', () => {
  const MANDATE = {
    id: '01900000-0000-7000-8000-0000000003d1',
    creditor: 'Aigües de Lleida',
    allowed: true,
    since: '2026-12-01T10:00:00.000Z',
  };
  const DEBIT = {
    id: '01900000-0000-7000-8000-0000000003d2',
    creditor: 'Aigües de Lleida',
    amountCents: 1850,
    at: '2026-12-20T08:00:00.000Z',
    returned: false,
    returnable: true,
  };

  test('se ve quién pasa recibos, se le quita el permiso y un recibo se devuelve tras confirmar', async () => {
    const list = { mandates: [MANDATE], debits: [DEBIT] };
    const calls = mockServer({
      '/v1/banco/account': [ACCOUNT, ACCOUNT, ACCOUNT],
      '/v1/banco/debits': [
        list,
        { ...list, mandates: [{ ...MANDATE, allowed: false }] },
        { mandates: [MANDATE], debits: [{ ...DEBIT, returned: true, returnable: false }] },
      ],
      [`/v1/banco/debits/${DEBIT.id}/return`]: [movement({ kind: 'reembolso', amountCents: 1850 })],
    });
    await renderRouter(routes(), { initialUrl: '/banco/recibos' });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Quitar el permiso a Aigües de Lleida' }),
    );
    expect(await screen.findByText('Sin permiso: no puede cobrarte')).toBeTruthy();
    expect(calls.find((c) => c.path.includes('/mandates/'))?.body).toEqual({ allowed: false });

    const name = /Devolver 18,50\s€ de Aigües de Lleida/;
    await fireEvent.press(screen.getByRole('button', { name }));
    expect(calls.some((c) => c.path.endsWith('/return'))).toBe(false);
    await fireEvent.press(screen.getAllByRole('button', { name }).at(-1)!);
    expect(await screen.findByText('Devuelto')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/return'))?.body).toEqual({
      idempotencyKey: expect.any(String),
    });
  });
});

describe('Enviar a quien no tiene Banco (AUD-04)', () => {
  test('lo dice en vez de «no encontrado»', async () => {
    mockServer({ [`/v1/banco/payees/${LAIA.accountId}`]: [serverFailure(404, 'NOT_FOUND')] });
    await renderRouter(routes(), { initialUrl: `/banco/importe?para=${LAIA.accountId}` });
    expect(await screen.findByText('Todavía no usa Banco')).toBeTruthy();
    expect(screen.queryByText('No encontrado.')).toBeNull();
  });
});
