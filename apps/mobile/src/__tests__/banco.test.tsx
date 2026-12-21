import type { BankStatus, MoneyRequest, Movement } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { maskIban, parseAmount } from '@/pillars/banco/money';
import { mockServer, routes, signedIn } from '@/testing/router';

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
const UUID = /^[0-9a-f-]{36}$/;
const NO_ACCOUNT = { account: null, verified: true };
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
    mockServer({ '/v1/banco/account': [{ account: null, verified: false }] });
    await renderRouter(routes(), { initialUrl: '/banco' });
    expect(await screen.findByText(/primero tienes que verificar/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar mi identidad' })).toBeTruthy();
    expect(screen.queryByLabelText('Dirección fiscal')).toBeNull();
  });

  test('con dirección, situación laboral y contrato aceptado se abre', async () => {
    const calls = mockServer({
      '/v1/banco/account': [...twice(NO_ACCOUNT), ACCOUNT.account, ACCOUNT, ACCOUNT],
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
    expect(screen.getByText('1 petición espera tu respuesta')).toBeTruthy();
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
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/decline'))).toBe(true));
    await fireEvent.press(screen.getByRole('button', { name: 'Retirar' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/banco/requests/${mine.id}`)).toBe(true),
    );
  });
});
