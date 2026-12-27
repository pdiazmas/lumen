import type {
  BankStatus,
  Card,
  MoneyRequest,
  Movement,
  MovementDetails,
  Pot,
  TransferCheckResult,
} from '@lumen/contracts';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { AppState } from 'react-native';
import { act, fireEvent, renderHook, renderRouter, screen, waitFor } from '@/testing/render';
import { bancoApi } from '@/pillars/banco/api';
import {
  bankDayFromToday,
  isWrongAmount,
  maskIban,
  monthsAgo,
  parseAmount,
} from '@/pillars/banco/money';
import { useCardControls } from '@/pillars/banco/useCardControls';
import { forgetCode } from '@/shell/confirmationCode';
import { i18n } from '@/shell/i18n';
import { dayFromToday } from '@/shell/calendarDay';
import {
  confirmationReplies,
  mockServer,
  noAnswer,
  routes,
  serverFailure,
  signedIn,
} from '@/testing/router';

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
const NO_DETAILS: MovementDetails = {
  transfer: null,
  dispute: null,
  merchantBlocked: false,
  debit: null,
};
/** Lo que pide el detalle de un movimiento al abrirse. */
const opened = (item: Movement, details: Partial<MovementDetails> = {}) => ({
  [`/v1/banco/movements/${item.id}`]: twice(item),
  [`/v1/banco/movements/${item.id}/details`]: twice({ ...NO_DETAILS, ...details }),
});
const UUID = /^[0-9a-f-]{36}$/;
const NO_POTS = { pots: [], totalCents: 0 };
const NO_ACCOUNT = { account: null, verified: true, sandbox: true };
/** Las pantallas que recargan al volver piden dos veces al abrirse. */
const twice = <T,>(value: T) => [value, value];

beforeEach(signedIn);
beforeEach(forgetCode);

describe('importes (regla de Banco: céntimos enteros)', () => {
  test('se leen con coma o punto y sin coma flotante', () => {
    expect(parseAmount('12,50')).toBe(1250);
    expect(parseAmount('12.5')).toBe(1250);
    expect(parseAmount(' 7 ')).toBe(700);
    expect(parseAmount('0,07')).toBe(7);
    expect(parseAmount('19,99')).toBe(1999);
    expect(parseAmount('1.500')).toBe(150_000);
    for (const wrong of ['', '0', 'abc', '1,234', '-5', '10001', '1e3']) {
      expect(parseAmount(wrong)).toBeNull();
    }
    // A medio escribir todavía no es un error.
    for (const typing of ['', '0', '0,', '0,0', '12,']) expect(isWrongAmount(typing)).toBe(false);
    for (const wrong of ['10001', '1,234', '-5']) expect(isWrongAmount(wrong)).toBe(true);
    // El mes es el del banco, en hora peninsular: a las 23:30 UTC del 31 ya es enero.
    expect(monthsAgo(0, new Date('2026-12-31T23:30:00Z'))).toBe('2027-01');
    expect(monthsAgo(2, new Date('2026-01-15T10:00:00Z'))).toBe('2025-11');
    expect(bankDayFromToday(0, new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(bankDayFromToday(1, new Date('2026-02-28T10:00:00Z'))).toBe('2026-03-01');
    // «1,500» son mil quinientos solo con la app en inglés.
    i18n.language = 'en';
    expect([parseAmount('1,500'), parseAmount('1,250.50')]).toEqual([150_000, 125_050]);
    i18n.language = 'es';
    expect(parseAmount('1,500')).toBeNull();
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
    await fireEvent.press(screen.getByText(/He visto las comisiones/));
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
      ...opened(TOPUP),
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

describe('Ronda 4 de la auditoría', () => {
  const HOME = {
    '/v1/banco/account': twice(ACCOUNT),
    '/v1/banco/movements': twice({ movements: [], next: null }),
    '/v1/banco/requests': twice({ requests: [] }),
  };

  test('al tocar el IBAN se ve entero y se copia (R4B-08)', async () => {
    const copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
    mockServer(HOME);
    await renderRouter(routes(), { initialUrl: '/banco' });
    await fireEvent.press(await screen.findByRole('button', { name: 'IBAN terminado en 4417' }));
    expect(await screen.findByText('ES12 9999 0001 0012 3456 4417')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Copiar el IBAN' }));
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeTruthy();
    expect(copy).toHaveBeenCalledWith('ES12 9999 0001 0012 3456 4417');
    copy.mockRestore();
  });

  test('los movimientos se buscan en el servidor y se dice si no hay ninguno (R4B-09)', async () => {
    const calls = mockServer({
      '/v1/banco/movements': [
        { movements: [movement(), TOPUP], next: null },
        { movements: [], next: null },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/banco/movimientos' });
    await screen.findByText('Enviado a Laia Giró');
    await fireEvent.changeText(
      screen.getByLabelText('Buscar por concepto, comercio o persona'),
      ' café & té ',
    );
    expect(await screen.findByText('Ningún movimiento coincide')).toBeTruthy();
    expect(calls.at(-1)?.query).toBe('?filter=todo&q=caf%C3%A9%20%26%20t%C3%A9');
  });

  test('si otro mes no carga, no se ven las cifras del anterior con su nombre (R4B-01)', async () => {
    const summary = {
      month: monthsAgo(0),
      spentCents: 42_000,
      receivedCents: 0,
      byKind: [],
      budgetCents: null,
    };
    mockServer({ '/v1/banco/summary': [summary, serverFailure(500, 'INTERNAL')] });
    await renderRouter(routes(), { initialUrl: '/banco/resumen' });
    expect(await screen.findByText(/^420,00\s€$/)).toBeTruthy();
    const [, before] = screen.getAllByRole('button', { name: / de 20\d\d$/ });
    await fireEvent.press(before!);
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByText(/^420,00\s€$/)).toBeNull();
  });

  test.each(['/banco/enviar', '/banco/dividir'])(
    'en %s, una búsqueda que falla no dice que no hay nadie (R4B-02, R4B-03)',
    async (initialUrl) => {
      const nobody = 'Nadie con ese usuario tiene cuenta en Banco';
      mockServer({
        '/v1/banco/payees': [
          { recent: [LAIA], results: [] },
          serverFailure(500, 'INTERNAL'),
          { recent: [LAIA], results: [] },
        ],
      });
      await renderRouter(routes(), { initialUrl });
      await screen.findByText('Laia Giró');
      await fireEvent.changeText(screen.getByLabelText('Buscar por @usuario'), 'montse');
      const retry = await screen.findByRole('button', { name: 'Reintentar' });
      expect(screen.queryByText(nobody)).toBeNull();
      await fireEvent.press(retry);
      expect(await screen.findByText(nobody)).toBeTruthy();
    },
  );

  test('sin saber el saldo no se dice que falta dinero ni se puede seguir (R4B-04)', async () => {
    mockServer({
      '/v1/banco/beneficiaries': [serverFailure(500, 'INTERNAL')],
      '/v1/banco/account': [ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir?importe=248,60' });
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByText('No tienes saldo suficiente')).toBeNull();
    expect(screen.queryByText(/^Disponible/)).toBeNull();
  });

  test('una pantalla que tarda lo dice (ACC-14)', async () => {
    let answer: (value: BankStatus) => void = () => undefined;
    const status = jest
      .spyOn(bancoApi, 'status')
      .mockReturnValue(new Promise((resolve) => (answer = resolve)));
    mockServer({ '/v1/banco/pots': twice(NO_POTS) });
    await renderRouter(routes(), { initialUrl: '/banco/comisiones' });
    // Se abre ya con el reloj de verdad: el aviso sale pasado un momento.
    await act(async () => router.push('/banco/sacar'));
    expect(await screen.findByLabelText('Cargando…')).toBeTruthy();
    await act(async () => answer(ACCOUNT));
    expect(screen.queryByLabelText('Cargando…')).toBeNull();
    status.mockRestore();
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

  const pay = async () => {
    await fireEvent.press(await screen.findByRole('button', { name: 'Continuar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
  };
  const keysOf = (calls: { path: string; body: unknown }[]) =>
    calls
      .filter((c) => c.path === '/v1/banco/payments')
      .map((c) => (c.body as { idempotencyKey: string }).idempotencyKey);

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
    await renderRouter(routes(), {
      initialUrl: `/banco/importe?para=${LAIA.accountId}&desde=citas`,
    });
    // Desde un chat de Citas se avisa de las estafas.
    expect(await screen.findByText(/^Nunca envíes dinero a quien no conoces/)).toBeTruthy();
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '12,50');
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

  test('sin respuesta no se sabe si salió: lo dice, y repetirlo no paga dos veces', async () => {
    const once = {
      [`/v1/banco/payees/${LAIA.accountId}`]: twice({ person: LAIA, firstTime: false }),
    };
    const calls = mockServer({
      ...once,
      '/v1/banco/account': twice(ACCOUNT),
      '/v1/banco/payments': [noAnswer(), noAnswer(), movement(), movement()],
    });
    const url = `/banco/importe?para=${LAIA.accountId}&importe=12,50&concepto=Cena`;
    const keys = () => keysOf(calls);
    await renderRouter(routes(), { initialUrl: url });
    await pay();
    expect(await screen.findByText(/No hemos recibido respuesta/)).toBeTruthy();
    // Se sale y se vuelve a entrar: sigue siendo el mismo pago.
    await renderRouter(routes(), { initialUrl: url });
    await pay();
    await waitFor(() => expect(new Set(keys()).size).toBe(1));
    expect(keys().length).toBeGreaterThan(1);
  });

  test('un fallo del servidor al pagar avisa de que quizá ha salido', async () => {
    mockServer({
      ...payee(),
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/payments': [serverFailure(502, 'INTERNAL')],
    });
    await renderRouter(routes(), {
      initialUrl: `/banco/importe?para=${LAIA.accountId}&importe=9&concepto=Pan`,
    });
    await pay();
    expect(await screen.findByText(/No hemos recibido respuesta/)).toBeTruthy();
  });

  test('un «demasiados intentos» entre medias no olvida el primer envío, y si salió lo dice', async () => {
    const calls = mockServer({
      ...payee(),
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/payments': [
        noAnswer(),
        noAnswer(),
        serverFailure(429, 'RATE_LIMITED'),
        movement(),
        movement(),
      ],
    });
    const url = `/banco/importe?para=${LAIA.accountId}&importe=12,50&concepto=Taxi`;
    const keys = () => keysOf(calls);
    await renderRouter(routes(), { initialUrl: url });
    await pay();
    expect(await screen.findByText(/No hemos recibido respuesta/)).toBeTruthy();
    while (!screen.queryByText('Esto ya estaba hecho')) {
      const before = keys().length;
      await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
      await waitFor(() => expect(keys().length).toBeGreaterThan(before));
      await act(async () => undefined);
    }
    expect(new Set(keys()).size).toBe(1);
    // Hacer otro es una operación nueva.
    const before = keys().length;
    await fireEvent.press(screen.getByRole('button', { name: 'Hacer otro igual' }));
    await pay();
    await waitFor(() => expect(keys().length).toBeGreaterThan(before));
    expect(new Set(keys()).size).toBe(2);
  });

  test('avisa de que no hay saldo al escribir el importe, sin llegar a confirmar', async () => {
    mockServer({ ...payee(), '/v1/banco/account': [ACCOUNT] });
    await renderRouter(routes(), { initialUrl: `/banco/importe?para=${LAIA.accountId}` });
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '500');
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
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '3');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar petición' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/banco/requests')?.body).toEqual({
        from: LAIA.accountId,
        amountCents: 300,
        concept: '',
        idempotencyKey: expect.stringMatching(UUID),
      }),
    );
    expect(await screen.findByText('Has pedido 3,00 € a Laia')).toBeTruthy();
  });

  const mine = request({ id: '01900000-0000-7000-8000-0000000003b2', mine: true });
  const openRequests = async () => {
    const calls = mockServer({
      '/v1/banco/account': Array(5).fill(ACCOUNT),
      '/v1/banco/requests': Array(5).fill({ requests: [request(), mine] }),
      [`/v1/banco/requests/${request().id}/pay`]: [movement({ amountCents: -300 })],
    });
    await renderRouter(routes(), { initialUrl: '/banco/peticiones' });
    expect(await screen.findByText('Te piden')).toBeTruthy();
    expect(screen.getByText('Has pedido')).toBeTruthy();
    return calls;
  };

  test('una petición recibida se paga desde la hoja de pago y acaba diciendo que se ha enviado', async () => {
    const calls = await openRequests();
    await fireEvent.press(screen.getByRole('button', { name: /^Pagar 3,00\s€ a Laia Giró$/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/pay'))?.body).toEqual({
        idempotencyKey: expect.stringMatching(UUID),
      }),
    );
    expect(await screen.findByText(/^3,00\s€ enviados a Laia Giró$/)).toBeTruthy();
    expect(screen.getByText('LUM-000003A1')).toBeTruthy();
  });

  test('rechazar una petición o retirar la propia', async () => {
    const calls = await openRequests();
    // Rechazar y retirar piden confirmación en una hoja.
    const confirm = async (row: string, sheet: string) => {
      await fireEvent.press(screen.getByRole('button', { name: row }));
      await fireEvent.press(screen.getByRole('button', { name: sheet }));
    };
    await confirm('Rechazar la petición de Laia Giró', 'Rechazar');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/decline'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Rechazar' })).toBeNull());
    await confirm('Retirar la petición a Laia Giró', 'Retirar');
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/banco/requests/${mine.id}`)).toBe(true),
    );
  });

  test('una petición que ya no está pendiente lo dice y la lista se pone al día', async () => {
    mockServer({
      '/v1/banco/account': twice(ACCOUNT),
      '/v1/banco/requests': [
        { requests: [request()] },
        { requests: [request({ status: 'cancelada' })] },
      ],
      [`/v1/banco/requests/${request().id}/pay`]: [serverFailure(409, 'CONFLICT')],
    });
    await renderRouter(routes(), { initialUrl: '/banco/peticiones' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Pagar 3,00/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText('Esta petición ya no está pendiente.')).toBeTruthy();
    // La hoja sigue abierta con el motivo; detrás, la lista ya dice cómo ha quedado.
    expect(await screen.findByText('Cancelada', { includeHiddenElements: true })).toBeTruthy();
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
    await fireEvent.press(screen.getByRole('button', { name: 'Crear: Tarjeta desechable' }));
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
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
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

  test('abrir un control pide el código si hace falta, y al acertarlo se guarda (R7A-01)', async () => {
    const controls = { ...card().controls, atm: true };
    const calls = mockServer({
      [CARD_PATH]: [card(), serverFailure(403, 'CONFIRMATION_REQUIRED'), card({ controls })],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
      ...confirmationReplies(),
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    const atm = () => screen.getByRole('switch', { name: 'Retirada en cajeros' });
    await screen.findByText('Gastado este mes: 12,00 € de 1500,00 €');
    await fireEvent.press(atm());
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(atm().props.accessibilityState.checked).toBe(true));
    const sent = calls.filter((c) => c.path === CARD_PATH && c.body).map((c) => c.body);
    expect(sent).toEqual([{ controls: { atm: true } }, { controls: { atm: true } }]);
  });

  test('sin confirmar, lo que cierra la tarjeta se guarda igual y se dice lo que no (R8B-03)', async () => {
    const closed = { ...card().controls, online: false };
    const calls = mockServer({
      [CARD_PATH]: [
        card(),
        serverFailure(403, 'CONFIRMATION_REQUIRED'),
        card({ controls: closed }),
      ],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
      ...confirmationReplies(),
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    await screen.findByText('Gastado este mes: 12,00 € de 1500,00 €');
    const control = (name: string) => screen.getByRole('switch', { name });
    // Los dos a la vez: el segundo se toca antes de que conteste el primero.
    await act(async () => {
      fireEvent.press(control('Pagos en el extranjero'));
      fireEvent.press(control('Pagos por internet'));
    });
    expect(await screen.findByText(/para dar más margen a la tarjeta/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(
      await screen.findByText('Sin el código no se ha cambiado: Pagos en el extranjero.'),
    ).toBeTruthy();
    expect(control('Pagos por internet').props.accessibilityState.checked).toBe(false);
    expect(control('Pagos en el extranjero').props.accessibilityState.checked).toBe(false);
    const sent = calls.filter((c) => c.path === CARD_PATH && c.body).map((c) => c.body);
    expect(sent.at(-1)).toEqual({ controls: { online: false } });
  });

  test('volver a abrir la hoja del código no manda otro, y sin más códigos vale el último (R8B-01)', async () => {
    const asks = serverFailure(403, 'CONFIRMATION_REQUIRED');
    const calls = mockServer({
      [CARD_PATH]: [card({ status: 'congelada' }), asks, asks, card()],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
      ...confirmationReplies(),
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    const unfreeze = async () =>
      fireEvent.press(await screen.findByRole('button', { name: 'Descongelar' }));
    await unfreeze();
    expect(await screen.findByText(/para descongelar la tarjeta/)).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar' }));
    await unfreeze();
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByRole('button', { name: 'Congelar' })).toBeTruthy();
    expect(calls.filter((c) => c.path === '/v1/account/confirmation')).toHaveLength(1);
  });

  test('sin más códigos por ahora, la hoja lo dice y ofrece ayuda', async () => {
    mockServer({
      [CARD_PATH]: [card({ status: 'congelada' }), serverFailure(403, 'CONFIRMATION_REQUIRED')],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
      '/v1/account/confirmation': [serverFailure(429, 'RATE_LIMITED')],
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Descongelar' }));
    expect(await screen.findByText(/ahora no podemos mandar otro/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reenviar el código' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Hablar con soporte' })).toBeTruthy();
  });

  test('los datos de la tarjeta no se pueden capturar y se tapan al salir de la app', async () => {
    mockServer({
      [CARD_PATH]: [card()],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
      [`${CARD_PATH}/details`]: [{ pan: '9999991234564417', expiry: '12/30', cvv: '123' }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Ver datos' }));
    expect(await screen.findByText('123')).toBeTruthy();
    expect(usePreventScreenCapture).toHaveBeenCalled();
    await act(async () =>
      jest
        .mocked(AppState.addEventListener)
        .mock.calls.forEach(([, listener]) => listener('inactive')),
    );
    expect(screen.queryByText('123')).toBeNull();
  });

  test('dos controles tocados seguidos se guardan los dos; si falla, vuelve lo de antes', async () => {
    const both = { ...card().controls, abroad: true, atm: true };
    const calls = mockServer({
      [CARD_PATH]: [
        card({ controls: { ...both, atm: false } }),
        card({ controls: both }),
        serverFailure(500, 'INTERNAL'),
      ],
    });
    const saved = jest.fn();
    const { result } = await renderHook(() => useCardControls(card(), saved));
    const shown = () => result.current.shown(card().controls);
    await act(async () => {
      result.current.change({ abroad: true });
      result.current.change({ atm: true });
    });
    await waitFor(() => expect(saved).toHaveBeenLastCalledWith(card({ controls: both })));
    expect(calls.map((c) => c.body)).toEqual([
      { controls: { abroad: true } },
      { controls: { atm: true } },
    ]);
    await act(async () => result.current.change({ online: false }));
    expect(result.current.error).toBe('Algo ha ido mal. Inténtalo de nuevo.');
    expect(shown()).toEqual(card().controls);
  });

  test('lo tocado mientras se guarda no se pierde aunque otro control pida el código (R9B-04)', async () => {
    const asks = () => serverFailure(403, 'CONFIRMATION_REQUIRED');
    const calls = mockServer({ [CARD_PATH]: [asks(), card(), card()] });
    const saved = jest.fn();
    const { result } = await renderHook(() => useCardControls(card(), saved));
    await act(async () => {
      result.current.change({ abroad: true });
      result.current.change({ online: false });
    });
    await waitFor(() => expect(result.current.sheet).toBeTruthy());
    expect(calls.filter((c) => c.path === CARD_PATH).map((c) => c.body)).toEqual([
      { controls: { abroad: true } },
      { controls: { online: false } },
    ]);
  });

  const orderPhysical = async () => {
    await renderRouter(routes(), { initialUrl: '/banco/tarjeta-fisica' });
    await fireEvent.changeText(await screen.findByLabelText('Nombre en la tarjeta'), 'Marta Soler');
    await fireEvent.changeText(screen.getByLabelText('Dirección de envío'), 'Carrer Major 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir tarjeta' }));
  };

  test('si la tarjeta ya está pedida, se enseña en vez de un error (R9B-05)', async () => {
    mockServer({
      '/v1/banco/cards/physical': [serverFailure(409, 'CONFLICT')],
      '/v1/banco/cards': [{ cards: [card({ kind: 'fisica', status: 'pedida' })] }],
    });
    await orderPhysical();
    expect(await screen.findByText('Ya tienes tu tarjeta física')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver la tarjeta' })).toBeTruthy();
  });

  const DECLINE = {
    id: '01900000-0000-7000-8000-0000000003c9',
    merchant: 'Comercio de prueba',
    amountCents: 1200,
    channel: 'online',
    reason: 'extranjero',
    at: '2026-12-22T21:00:00.000Z',
  };

  test('lo que la tarjeta no dejó pasar queda en su ficha con el motivo', async () => {
    mockServer({
      [CARD_PATH]: [card()],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [DECLINE] }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    expect(await screen.findByText('Compras rechazadas')).toBeTruthy();
    expect(screen.getByText(/Tienes apagados los pagos en el extranjero/)).toBeTruthy();
  });

  test('la compra simulada manda los controles elegidos y enseña el rechazo', async () => {
    const calls = mockServer({
      [CARD_PATH]: [card(), card()],
      '/v1/banco/account': [ACCOUNT],
      [`${CARD_PATH}/declines`]: [{ declines: [] }, { declines: [DECLINE] }],
      [`${CARD_PATH}/purchases`]: [
        serverFailure(402, 'CARD_DECLINED'),
        movement({ kind: 'tarjeta', counterparty: null, amountCents: -1200 }),
      ],
    });
    await renderRouter(routes(), { initialUrl: `/banco/tarjeta/${card().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Simular una compra' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'En el extranjero' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar 12,00 €' }));
    expect(await screen.findByText('Tienes apagados los pagos en el extranjero.')).toBeTruthy();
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
      [`${CARD_PATH}/declines`]: [{ declines: [] }],
      [`${CARD_PATH}/activation`]: [card({ kind: 'fisica' })],
    });
    await orderPhysical();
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
      expect(calls.find((c) => c.body)?.body).toEqual({
        name: 'Piso',
        goalCents: 60_000,
        idempotencyKey: expect.stringMatching(UUID),
      }),
    );
  });

  test('añadir dinero manda una clave de operación y actualiza la hucha', async () => {
    const calls = mockServer({
      '/v1/banco/account': twice(ACCOUNT),
      '/v1/banco/pots': [
        { pots: [pot()], totalCents: 62_000 },
        { pots: [pot({ balanceCents: 64_000 })], totalCents: 64_000 },
      ],
      [`/v1/banco/pots/${pot().id}/deposits`]: [pot({ balanceCents: 64_000 })],
    });
    await renderRouter(routes(), { initialUrl: `/banco/hucha/${pot().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir dinero' }));
    await fireEvent.changeText(screen.getByLabelText('Importe en euros'), '20');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir 20,00 €' }));
    expect(await screen.findByText('640,00 € de 900,00 €')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      amountCents: 2000,
      idempotencyKey: expect.stringMatching(UUID),
    });
  });
});

describe('Transferir a un IBAN (BAN-10)', () => {
  const IBAN = 'ES3399990001861234567890';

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
      '/v1/banco/transfers/check': [{ name: 'no-coincide', availableOn: null }],
      '/v1/banco/transfers': [serverFailure(402, 'INSUFFICIENT_FUNDS'), sent],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir' });
    const next = () => screen.getByRole('button', { name: 'Continuar' });
    await fireEvent.press(await screen.findByText('Comunidad de vecinos'));
    // Sin importe no se continúa.
    await fireEvent.press(next());
    expect(screen.queryByText('Confirmar transferencia')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Importe en euros'), '40');
    await fireEvent.changeText(screen.getByLabelText('Concepto'), 'Derrama');
    await fireEvent.press(next());
    expect(await screen.findByText('Confirmar transferencia')).toBeTruthy();
    expect(screen.getByText('ES33 9999 0001 8612 3456 7890')).toBeTruthy();
    expect(screen.getByText(/El nombre no coincide/)).toBeTruthy();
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
    // El servidor dijo que no: lo siguiente es otra operación.
    expect(bodies[1]).not.toEqual(bodies[0]);
  });

  test('si aún no se puede transferir a ese banco se dice el día antes de confirmar', async () => {
    mockServer({
      '/v1/banco/beneficiaries': [{ beneficiaries: [{ iban: IBAN, name: 'Casero' }] }],
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/transfers/check': [{ name: 'sin-comprobar', availableOn: '2026-12-31' }],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir' });
    await fireEvent.press(await screen.findByText('Casero'));
    await fireEvent.changeText(screen.getByLabelText('Importe en euros'), '40');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText(/Podrás a partir del 31 de diciembre de 2026/)).toBeTruthy();
    expect(screen.queryByText('Confirmar transferencia')).toBeNull();
  });

  test('una transferencia ordinaria dice a qué IBAN va y qué día llega', async () => {
    mockServer(
      opened(movement({ kind: 'transferencia', counterparty: null, concept: 'Casero' }), {
        transfer: { iban: IBAN, concept: 'Alquiler', instant: false, arrivesOn: '2026-12-29' },
      }),
    );
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${movement().id}` });
    expect(await screen.findByText('En camino')).toBeTruthy();
    expect(screen.getByText('ES33 9999 0001 8612 3456 7890')).toBeTruthy();
    expect(screen.getByText('29 dic 2026')).toBeTruthy();
    expect(screen.getByText('Alquiler')).toBeTruthy();
    expect(screen.queryByText('Completado')).toBeNull();
  });

  test('una comprobación que llega tarde no vale para el destino nuevo', async () => {
    mockServer({
      '/v1/banco/beneficiaries': [
        {
          beneficiaries: [
            { iban: IBAN, name: 'Casero' },
            { iban: ACCOUNT.account!.iban, name: 'Hermana' },
          ],
        },
      ],
      '/v1/banco/account': [ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir' });
    await fireEvent.press(await screen.findByText('Casero'));
    await fireEvent.changeText(screen.getByLabelText('Importe en euros'), '40');
    let answer: (value: TransferCheckResult) => void = () => undefined;
    const check = jest
      .spyOn(bancoApi, 'checkTransfer')
      .mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await fireEvent.press(screen.getByText('Hermana'));
    await act(async () => answer({ name: 'coincide', availableOn: null }));
    expect(screen.queryByText('Confirmar transferencia')).toBeNull();
    check.mockRestore();
  });

  test('sacar el dinero pasa las huchas a la cuenta y rellena todo el saldo (EST3-03)', async () => {
    const calls = mockServer({
      '/v1/banco/account': [ACCOUNT, ACCOUNT, ACCOUNT],
      '/v1/banco/pots': [{ pots: [pot()], totalCents: 62_000 }, NO_POTS, NO_POTS],
      [`/v1/banco/pots/${pot().id}`]: [undefined],
      '/v1/banco/allowance': Array(3).fill({ leftCents: 300_000, moreAt: null }),
      '/v1/banco/cashback': Array(3).fill({ pendingCents: 0, earnedCents: 0 }),
      '/v1/banco/beneficiaries': [{ beneficiaries: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/banco/sacar' });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Pasar las huchas a la cuenta' }),
    );
    // Con dinero en huchas no se ofrece aún transferir, y cerrarlas se confirma.
    expect(screen.queryByRole('button', { name: 'Transferir a otro banco' })).toBeNull();
    expect(
      await screen.findByText('Se cierra tu hucha y su dinero vuelve a la cuenta.'),
    ).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith(pot().id))).toBe(false);
    // En el árbol, la hoja va antes que el pie.
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Pasar las huchas a la cuenta' })[0]!,
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Transferir a otro banco' }));
    expect(calls.some((c) => c.path.endsWith(pot().id))).toBe(true);
    expect(await screen.findByDisplayValue('248,60')).toBeTruthy();
  });

  test('con una hucha vacía se transfiere sin cerrarla, y de una vez solo lo que deja el tope', async () => {
    mockServer({
      '/v1/banco/account': Array(3).fill({
        ...ACCOUNT,
        account: { ...ACCOUNT.account!, balanceCents: 950_000 },
      }),
      '/v1/banco/pots': twice({ pots: [pot({ balanceCents: 0 })], totalCents: 0 }),
      '/v1/banco/allowance': twice({ leftCents: 120_000, moreAt: '2026-12-27T10:00:00.000Z' }),
      '/v1/banco/cashback': twice({ pendingCents: 31, earnedCents: 0 }),
      '/v1/banco/beneficiaries': [{ beneficiaries: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/banco/sacar' });
    expect(
      await screen.findByText(/hasta 3000,00\s€ al día y 10\.000,00\s€ en 30 días/),
    ).toBeTruthy();
    // Lo que queda del tope, desde cuándo habrá más y el cashback, que se perdería (R9B-03, R9B-09).
    expect(
      screen.getByText(/Ahora puedes sacar 1200,00\s€\. Podrás sacar más a partir/),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Cashback por cobrar/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pasar las huchas a la cuenta' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Transferir a otro banco' }));
    expect(await screen.findByDisplayValue('1200')).toBeTruthy();
  });

  test.each([
    ['limitada', { restricted: true as const }, 'Tu cuenta está limitada'],
    ['sin verificar', { verified: false }, 'Verifica tu identidad'],
  ])('con la cuenta %s la portada solo ofrece sacar el dinero', async (_, status, title) => {
    mockServer({
      '/v1/banco/account': [{ ...ACCOUNT, ...status }],
      '/v1/banco/movements': [{ movements: [], next: null }],
      '/v1/banco/requests': [{ requests: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/banco' });
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sacar tu dinero' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recargar' })).toBeNull();
  });

  test('limitada y sin cuenta no se le pide verificarse', async () => {
    mockServer({ '/v1/banco/account': [{ ...NO_ACCOUNT, restricted: true }] });
    await renderRouter(routes(), { initialUrl: '/banco' });
    expect(await screen.findByText('Tu cuenta está limitada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Verificar mi identidad' })).toBeNull();
  });

  test('con un IBAN que no lo parece no se continúa', async () => {
    mockServer({
      '/v1/banco/beneficiaries': [{ beneficiaries: [] }],
      '/v1/banco/account': [ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/banco/transferir' });
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '10');
    await fireEvent.changeText(screen.getByLabelText('Nombre del beneficiario'), 'Casero');
    await fireEvent.changeText(screen.getByLabelText('IBAN'), '1234');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.queryByText('Confirmar transferencia')).toBeNull();
    // Con forma de IBAN pero una cifra cambiada: se dice al salir del campo, no mientras se teclea.
    const wrong = 'Este IBAN no es correcto. Revisa las cifras.';
    await fireEvent.changeText(screen.getByLabelText('IBAN'), 'ES78 9999 0001 8612 3456 7890');
    expect(screen.queryByText(wrong)).toBeNull();
    await fireEvent(screen.getByLabelText('IBAN'), 'blur');
    expect(screen.getByText(wrong)).toBeTruthy();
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
      [`/v1/banco/movements/${charge.id}`]: twice(charge),
      [`/v1/banco/movements/${charge.id}/details`]: [
        NO_DETAILS,
        { ...NO_DETAILS, merchantBlocked: true },
      ],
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
    // Desde el mismo sitio se vuelve atrás.
    expect(screen.getByRole('button', { name: 'Desbloquear Gimnasio Ponent' })).toBeTruthy();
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
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '90');
    await fireEvent.changeText(screen.getByLabelText('Concepto'), 'Cena de Navidad');
    await fireEvent.press(await screen.findByRole('button', { name: 'Laia Giró' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Pedir 45,00\s€ a cada persona$/ }));
    expect(await screen.findByText(/^Has pedido 45,00\s€ a 1 persona$/)).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      totalCents: 9000,
      concept: 'Cena de Navidad',
      people: [LAIA.accountId],
      idempotencyKey: expect.stringMatching(UUID),
    });
  });

  test('desde un chat llega con la persona ya elegida (CIT-27)', async () => {
    mockServer({
      '/v1/banco/payees': [{ recent: [], results: [] }],
      [`/v1/banco/payees/${LAIA.accountId}`]: [{ person: LAIA, firstTime: false }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/dividir?con=${LAIA.accountId}` });
    const box = await screen.findByRole('button', { name: 'Laia Giró' });
    expect(box.props.accessibilityValue.text).toBe('marcada');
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

  test('quien ya no tiene cuenta sale sin nombre y su parte cuenta', async () => {
    mockServer({
      '/v1/banco/splits': [{ splits: [{ ...split, unnamed: ['pagada'] }] }],
    });
    await renderRouter(routes(), { initialUrl: '/banco/divididos' });
    expect(await screen.findByText('Han pagado 1 de 2 personas')).toBeTruthy();
    expect(screen.getByText('Alguien')).toBeTruthy();
  });

  test('de una compra devuelta en parte solo se divide lo que queda', async () => {
    mockServer({
      ...opened(movement({ kind: 'compra', counterparty: null }), { refundedCents: 250 }),
      '/v1/banco/payees': [{ recent: [], results: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${movement().id}` });
    expect(await screen.findByText(/^Devueltos 2,50\s€ de 12,50\s€$/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Dividir este gasto' }));
    expect((await screen.findByLabelText('Importe en euros')).props.value).toBe('10');
  });

  test('una compra devuelta del todo lo dice y ya no se divide', async () => {
    mockServer(opened(movement({ kind: 'compra', counterparty: null }), { refundedCents: 1250 }));
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${movement().id}` });
    expect(await screen.findByText('Devuelto')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dividir este gasto' })).toBeNull();
  });

  test('un gasto se divide desde su detalle, con el importe ya puesto', async () => {
    mockServer({
      ...opened(movement()),
      '/v1/banco/payees': [{ recent: [], results: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${movement().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Dividir este gasto' }));
    expect((await screen.findByLabelText('Importe en euros')).props.value).toBe('12,50');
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
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '600');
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
    nextOn: '2099-01-05',
    lastFailed: true,
  };
  const dispute = {
    id: '01900000-0000-7000-8000-0000000003e2',
    movementId: movement().id,
    merchant: 'Cinema Plus',
    amountCents: 899,
    reason: 'duplicado',
    status: 'abierta',
    at: '2026-12-22T21:00:00.000Z',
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
    expect(await screen.findByText(/450,00\s€/)).toBeTruthy();
    expect(screen.getByText(/Próximo: 5 ene 2099 · Cada mes/)).toBeTruthy();
    expect(screen.getByText('No se pudo cobrar')).toBeTruthy();
    const cancel = 'Cancelar el pago programado a Laia Giró';
    await fireEvent.press(screen.getByRole('button', { name: cancel }));
    expect(calls).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Mantener el pago' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar los pagos' }));
    expect(await screen.findByText('No tienes pagos programados')).toBeTruthy();
  });

  test('uno que ya no se intentará lo dice y se puede pagar o quitar', async () => {
    const calls = mockServer({
      '/v1/banco/scheduled': [
        { scheduled: [{ ...scheduled, nextOn: '2026-12-01', ended: true }] },
        { scheduled: [] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/banco/programados' });
    expect(await screen.findByText(/No salió el 1 dic 2026 y ya no se intentará/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Pagar 450,00\s€ a Laia Giró$/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Quitar de la lista/ }));
    expect(await screen.findByText('No tienes pagos programados')).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith(scheduled.id))).toBe(true);
  });

  test('pagar a mano uno que no salió lo quita de la lista al enviarlo', async () => {
    const calls = mockServer({
      '/v1/banco/scheduled': [
        { scheduled: [{ ...scheduled, nextOn: '2026-12-01', ended: true }] },
        { scheduled: [] },
      ],
      [`/v1/banco/payees/${LAIA.accountId}`]: [{ person: LAIA, firstTime: false }],
      '/v1/banco/account': [{ ...ACCOUNT, account: { ...ACCOUNT.account, balanceCents: 90_000 } }],
      '/v1/banco/payments': [movement({ amountCents: -45_000 })],
    });
    await renderRouter(routes(), { initialUrl: '/banco/programados' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Pagar 450,00/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Continuar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText(/^450,00\s€ enviados a Laia$/)).toBeTruthy();
    expect(calls.some((c) => c.path === `/v1/banco/scheduled/${scheduled.id}`)).toBe(true);
  });

  test('uno que falló y se reintenta no llama «próxima» a una fecha pasada', async () => {
    mockServer({
      '/v1/banco/scheduled': [{ scheduled: [{ ...scheduled, nextOn: '2026-12-01' }] }],
    });
    await renderRouter(routes(), { initialUrl: '/banco/programados' });
    expect(await screen.findByText(/No salió el 1 dic 2026/)).toBeTruthy();
    expect(screen.queryByText(/Próximo/)).toBeNull();
  });

  test('programar pide importe, ritmo y fecha, y se confirma en la hoja de pago', async () => {
    const calls = mockServer({
      [`/v1/banco/payees/${LAIA.accountId}`]: [{ person: LAIA, firstTime: false }],
      '/v1/banco/account': [ACCOUNT],
      '/v1/banco/scheduled': [scheduled, { scheduled: [scheduled] }],
    });
    await renderRouter(routes(), { initialUrl: `/banco/programar?para=${LAIA.accountId}` });
    await fireEvent.changeText(await screen.findByLabelText('Importe en euros'), '450');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    // Sin fecha no se continúa.
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull();
    const day = dayFromToday(10);
    const typed = day.split('-').reverse().join('');
    await fireEvent.changeText(screen.getByLabelText('Primer pago'), '05012020');
    expect(screen.getByText('Elige un día de mañana en adelante, dentro de un año.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Primer pago'), typed);
    await fireEvent.press(screen.getByRole('button', { name: 'Cada semana' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        to: LAIA.accountId,
        amountCents: 45_000,
        concept: '',
        every: 'semanal',
        startsOn: day,
        idempotencyKey: expect.stringMatching(UUID),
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
      previousCents: 799,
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
    expect(screen.getByText(/8,99\s€ · .* · antes 7,99\s€/)).toBeTruthy();
    const block = { name: 'Bloquear Cinema Plus' };
    await fireEvent.press(screen.getByRole('button', block));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(screen.getAllByRole('button', block).at(-1)!);
    expect(await screen.findByText('Bloqueada')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ merchant: 'Cinema Plus' });
  });

  test('una compra lleva a su pedido, y su devolución también al cargo (R8A-07)', async () => {
    const refund = movement({ kind: 'reembolso', counterparty: null, amountCents: 1200 });
    const ORDER = '01900000-0000-7000-8000-0000000003e7';
    mockServer({
      [`/v1/banco/movements/${refund.id}`]: [refund],
      [`/v1/banco/movements/${refund.id}/details`]: [NO_DETAILS],
      [`/v1/banco/movements/${refund.id}/origin`]: [
        { chargeId: charge.id, place: { pillar: 'tienda', kind: 'pedido', id: ORDER } },
      ],
    });
    // Desde el aviso de seguridad, lo primero es poder congelar la cuenta (R8B-06).
    await renderRouter(routes(), {
      initialUrl: `/banco/movimiento/${refund.id}?aviso=seguridad`,
    });
    expect(await screen.findByRole('button', { name: 'Ver el cargo original' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'No he sido yo' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver el pedido' }));
    expect(screen).toHavePathname(`/tienda/pedido/${ORDER}`);
  });

  test('un cargo con tarjeta se reclama desde su detalle eligiendo el motivo', async () => {
    const calls = mockServer({
      [`/v1/banco/movements/${charge.id}`]: twice({ ...charge, at: new Date().toISOString() }),
      [`/v1/banco/movements/${charge.id}/details`]: [NO_DETAILS, { ...NO_DETAILS, dispute }],
      [`/v1/banco/movements/${charge.id}/dispute`]: [dispute],
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${charge.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Reclamar este cargo' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar reclamación' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(screen.getByText('Me lo han cobrado dos veces'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar reclamación' }));
    expect(await screen.findByRole('button', { name: /^Reclamación: / })).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ reason: 'duplicado', details: '' });
  });

  test('pasado el plazo un cargo ya no se puede reclamar', async () => {
    mockServer({
      ...opened({ ...charge, at: '2026-01-02T10:00:00.000Z' }),
    });
    await renderRouter(routes(), { initialUrl: `/banco/movimiento/${charge.id}` });
    expect(await screen.findByRole('button', { name: 'Bloquear este comercio' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reclamar este cargo' })).toBeNull();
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
    expect(await screen.findByText('Hemos parado tus pagos')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'He sido yo' }));
    await waitFor(() => expect(screen.queryByText('Hemos parado tus pagos')).toBeNull());
    expect(calls.some((c) => c.path === '/v1/banco/security/release')).toBe(true);
  });

  test.each([
    [FREE, 'Nadie de LUMEN te está llamando'],
    [{ ...FREE, staffCallSince: new Date().toISOString() }, 'Sí, te estamos llamando'],
    // Un anuncio viejo no vale: la llamada ya ha terminado.
    [{ ...FREE, staffCallSince: '2026-12-22T21:00:00.000Z' }, 'Nadie de LUMEN te está llamando'],
    [serverFailure(500, 'INTERNAL'), 'Ahora no podemos comprobarlo'],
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
    await fireEvent.press(screen.getAllByRole('button', { name: 'Devolver' }).at(-1)!);
    expect(await screen.findByText('Devuelto')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/return'))?.body).toEqual({
      idempotencyKey: expect.any(String),
    });
  });
});

describe('Enviar a quien no tiene Banco (AUD-04)', () => {
  test('lo dice en vez de «no encontrado»', async () => {
    mockServer({
      '/v1/banco/account': [ACCOUNT],
      [`/v1/banco/payees/${LAIA.accountId}`]: [serverFailure(404, 'NOT_FOUND')],
    });
    await renderRouter(routes(), { initialUrl: `/banco/importe?para=${LAIA.accountId}` });
    expect(await screen.findByText('Todavía no usa Banco')).toBeTruthy();
    expect(screen.queryByText('No encontrado.')).toBeNull();
  });

  test.each([
    ['importe', { restricted: true as const }, 'Sacar tu dinero'],
    ['programar', { restricted: true as const }, 'Sacar tu dinero'],
    ['importe', { verified: false }, 'Verificar mi identidad'],
  ])(
    'si quien no puede pagar es una misma, %s lo dice y da una salida (R10B-01)',
    async (page, limit, exit) => {
      mockServer({ '/v1/banco/account': [{ ...ACCOUNT, ...limit }] });
      await renderRouter(routes(), { initialUrl: `/banco/${page}?para=${LAIA.accountId}` });
      expect(await screen.findByRole('button', { name: exit })).toBeTruthy();
      expect(screen.queryByText('Todavía no usa Banco')).toBeNull();
    },
  );

  test('a quien no tiene cuenta tampoco se le programa, y se dice (R10B-01)', async () => {
    mockServer({
      '/v1/banco/account': [ACCOUNT],
      [`/v1/banco/payees/${LAIA.accountId}`]: [serverFailure(404, 'NOT_FOUND')],
    });
    await renderRouter(routes(), { initialUrl: `/banco/programar?para=${LAIA.accountId}` });
    expect(await screen.findByText('Todavía no usa Banco')).toBeTruthy();
  });

  test.each(['importe', 'programar'])(
    'si quien no tiene cuenta es una misma, %s ofrece abrirla (R9B-02)',
    async (page) => {
      const calls = mockServer({ '/v1/banco/account': [{ ...ACCOUNT, account: null }] });
      await renderRouter(routes(), { initialUrl: `/banco/${page}?para=${LAIA.accountId}` });
      expect(await screen.findByRole('button', { name: 'Abrir cuenta' })).toBeTruthy();
      expect(screen.queryByText('Todavía no usa Banco')).toBeNull();
      expect(calls).toHaveLength(1);
    },
  );
});
