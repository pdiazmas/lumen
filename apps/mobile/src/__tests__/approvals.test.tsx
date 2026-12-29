import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { Platform } from 'react-native';
import { cleanCode, formatCode, linkQr, readLinkQr } from '@/features/access/linkQr';
import { useAccessFlow } from '@/state/accessFlow';
import { useSession } from '@/state/session';
import {
  mockServer,
  routes,
  serverFailure,
  signedIn,
  signedOut,
  TEST_ACCOUNT,
  TEST_TOKENS,
} from '@/testing/router';

const REQUEST = 'r'.repeat(43);
const CODE = 'ABCDE23456';
const soon = () => new Date(Date.now() + 300_000).toISOString();
const approval = (kind: string) => ({
  id: '01900000-0000-7000-8000-0000000000aa',
  kind,
  deviceName: 'Navegador',
  createdAt: new Date().toISOString(),
  expiresAt: soon(),
});
const PENDING = '/v1/account/approvals';
const SLOW = { timeout: 8_000 };
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

test('el QR lleva el código y la clave de los chats, y no es un enlace', () => {
  const qr = linkQr(CODE, 'ab12');
  expect(readLinkQr(qr)).toEqual({ code: CODE, chatsKey: 'ab12' });
  expect(qr).not.toContain('//');
  for (const other of ['https://lumen.app/x', 'lumen-vincular:ABC', ''])
    expect(readLinkQr(other)).toBeNull();
  expect(cleanCode(` ${formatCode(CODE).toLowerCase()} `)).toBe(CODE);
});

describe('en el móvil (D-290)', () => {
  beforeEach(signedIn);

  test('aprueba con el número que enseña el navegador', async () => {
    const calls = mockServer({ [PENDING]: [[approval('second_factor')], [], [], []] });
    await renderRouter(routes(), { initialUrl: '/seguridad/aprobar' });
    expect(await screen.findByText('Entrar en «Navegador» sin la contraseña')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Número del navegador'), '42');
    await press('Aprobar');
    expect(await screen.findByText('Aprobado.')).toBeTruthy();
    const sent = calls.find((c) => c.path === `${PENDING}/${approval('confirm').id}`);
    expect(sent?.body).toEqual({ number: 42 });
  });

  test('con otro número la petición se va y se dice por qué', async () => {
    const path = `${PENDING}/${approval('confirm').id}`;
    mockServer({
      [PENDING]: [[approval('confirm')], [], [], []],
      [path]: [serverFailure(401, 'INVALID_CREDENTIALS')],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/aprobar' });
    await fireEvent.changeText(await screen.findByLabelText('Número del navegador'), '41');
    await press('Aprobar');
    expect(await screen.findByText(/Ese no es el número/)).toBeTruthy();
    expect(await screen.findByText('No hay nada por aprobar.')).toBeTruthy();
    expect(screen.getByText(/Ese no es el número/)).toBeTruthy();
  });

  test('deja entrar a un navegador con el código escrito, tras avisar del fraude', async () => {
    const calls = mockServer({
      [PENDING]: [[], [], [], []],
      [`${PENDING}/link/find`]: [approval('login')],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/aprobar' });
    expect(await screen.findByText('No hay nada por aprobar.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Código del navegador'), 'abcde-23456');
    await press('Continuar');
    expect(await screen.findByText('¿Eres tú quien está delante?')).toBeTruthy();
    expect(calls.some((c) => c.path === `${PENDING}/link`)).toBe(false);
    await press('Dejar entrar');
    expect(await screen.findByText('Listo: ese navegador ya está dentro.')).toBeTruthy();
    expect(calls.find((c) => c.path === `${PENDING}/link`)?.body).toEqual({ code: CODE });
  });

  test('un código caducado se dice', async () => {
    mockServer({
      [PENDING]: [[], [], [], []],
      [`${PENDING}/link/find`]: [serverFailure(410, 'CHALLENGE_EXPIRED')],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/aprobar' });
    await fireEvent.changeText(await screen.findByLabelText('Código del navegador'), CODE);
    await press('Continuar');
    expect(await screen.findByText(/no existe o ha caducado/)).toBeTruthy();
  });

  test('en el propio móvil no se ofrece pedírselo a otro', async () => {
    signedOut();
    mockServer({});
    useAccessFlow.setState({ pending: { id: 'p'.repeat(32), hint: null, username: null } });
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    expect(screen.queryByRole('button', { name: 'Aprobar desde tu móvil' })).toBeNull();
  });
});

describe('en el navegador (D-290)', () => {
  beforeEach(() => {
    signedOut();
    jest.replaceProperty(Platform, 'OS', 'web');
    useAccessFlow.setState({ pending: { id: 'p'.repeat(32), hint: null, username: null } });
  });
  afterEach(() => jest.restoreAllMocks());
  const ASK = '/v1/auth/second-factor/approval';
  const asked = { requestId: REQUEST, number: 42, expiresAt: soon() };

  test('enseña el número, espera y entra cuando el móvil aprueba', async () => {
    const calls = mockServer({
      [ASK]: [asked],
      '/v1/auth/approval': [
        { status: 'waiting' },
        {
          status: 'approved',
          chats: null,
          result: {
            status: 'authenticated',
            created: false,
            account: TEST_ACCOUNT,
            tokens: TEST_TOKENS,
          },
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    await press('Aprobar desde tu móvil');
    expect(await screen.findByText('42')).toBeTruthy();
    await waitFor(() => expect(useSession.getState().status).toBe('signedIn'), SLOW);
    expect(calls.filter((c) => c.path === '/v1/auth/approval').map((c) => c.body)).toEqual([
      { requestId: REQUEST },
      { requestId: REQUEST },
    ]);
    await act(async () => undefined);
  }, 15_000);

  test('si el móvil dice que no, se dice y la contraseña sigue ahí', async () => {
    mockServer({ [ASK]: [asked], '/v1/auth/approval': [{ status: 'denied' }] });
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    await press('Aprobar desde tu móvil');
    expect(await screen.findByText('Se ha rechazado desde el móvil.', {}, SLOW)).toBeTruthy();
    expect(screen.getByLabelText('Contraseña')).toBeTruthy();
  }, 15_000);

  test('sin ningún móvil dentro manda a la otra opción', async () => {
    mockServer({ [ASK]: [serverFailure(409, 'CONFLICT')] });
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    await press('Aprobar desde tu móvil');
    expect(await screen.findByText(/no se puede aprobar desde un móvil/)).toBeTruthy();
  });
});
