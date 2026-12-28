import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { router } from 'expo-router';
import {
  mockServer,
  routes,
  serverFailure,
  signedIn,
  signedOut,
  TEST_ACCOUNT,
  TEST_TOKENS,
} from '@/testing/router';
import { useAccessFlow } from '@/state/accessFlow';
import { useSession } from '@/state/session';

const challenge = {
  challengeId: 'reto-de-prueba-0123456789',
  expiresAt: new Date().toISOString(),
  resendAfterSeconds: 45,
};
const authenticated = (account: object) => ({
  status: 'authenticated',
  created: true,
  account,
  tokens: TEST_TOKENS,
});

describe('Crear cuenta (NUC-01)', () => {
  beforeEach(signedOut);

  test('sin teléfono válido, términos y mayoría de edad dice qué falta y no manda nada', async () => {
    const calls = mockServer({});
    const sent = () => calls.filter((c) => c.path === '/v1/auth/otp/start');
    await renderRouter(routes(), { initialUrl: '/registro' });
    const next = () => fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await next();
    expect(screen.getByText(/Revisa el número/)).toBeTruthy();
    expect(screen.getByText('Marca las dos casillas para seguir.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '+34 612 345 678');
    await fireEvent.press(screen.getByRole('button', { name: /Acepto los Términos/ }));
    await next();
    expect(screen.queryByText(/Revisa el número/)).toBeNull();
    expect(screen.getByText('Marca las dos casillas para seguir.')).toBeTruthy();
    expect(sent()).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: /18 años o más/ }));
    await next();
    await waitFor(() => expect(sent()).toHaveLength(1));
  });

  test('envía el código, lo verifica y pide el nombre de usuario', async () => {
    const calls = mockServer({
      '/v1/auth/otp/start': [challenge],
      '/v1/auth/otp/verify': [
        authenticated({ ...TEST_ACCOUNT, username: null, displayName: null }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/registro' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '+34 612 345 678');
    await fireEvent.press(screen.getByRole('button', { name: /Acepto los Términos/ }));
    await fireEvent.press(screen.getByRole('button', { name: /18 años o más/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
    const body = (path: string) => calls.find((c) => c.path === path)!.body;
    expect(body('/v1/auth/otp/start')).toEqual({
      contact: { channel: 'phone', destination: '+34612345678' },
      language: 'es',
      termsVersion: '2026-12',
      adultConfirmed: true,
    });
    expect(screen.getByText(/Caduca en 10 minutos/)).toBeTruthy();
    expect(screen.getByText('LUMEN nunca te pedirá este código')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '123456');
    await waitFor(() => expect(screen).toHavePathname('/usuario'));
    expect(body('/v1/auth/otp/verify')).toMatchObject({
      code: '123456',
      device: { platform: 'ios' },
    });
  });

  test('un código incorrecto muestra un error sin detalles', async () => {
    global.fetch = jest.fn(async (url: string) =>
      url.endsWith('/otp/start')
        ? { ok: true, status: 200, json: async () => challenge }
        : {
            ok: false,
            status: 401,
            json: async () => ({ error: { code: 'INVALID_CREDENTIALS', message: 'x' } }),
          },
    ) as unknown as typeof fetch;
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.press(screen.getByRole('button', { name: 'Correo' }));
    await fireEvent.changeText(
      screen.getByPlaceholderText('marta@ejemplo.com'),
      'marta@ejemplo.com',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '000000');
    expect(await screen.findByText(/El código no es correcto/)).toBeTruthy();
  });
  test('entrar con un número sin cuenta lo dice y lleva a crearla', async () => {
    global.fetch = jest.fn(async (url: string) =>
      url.endsWith('/otp/start')
        ? { ok: true, status: 200, json: async () => challenge }
        : {
            ok: false,
            status: 404,
            json: async () => ({ error: { code: 'ACCOUNT_NOT_FOUND', message: 'x' } }),
          },
    ) as unknown as typeof fetch;
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '+34 612 345 678');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '123456');
    expect(await screen.findByText(/aún no tiene cuenta/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(screen).toHavePathname('/registro'));
    expect(await screen.findByDisplayValue('+34612345678')).toBeTruthy();
  });
});

describe('Códigos por teléfono y email', () => {
  beforeEach(signedOut);
  const next = () => screen.getByRole('button', { name: 'Continuar' });
  const acceptAll = async () => {
    await fireEvent.press(screen.getByRole('button', { name: /Acepto los Términos/ }));
    await fireEvent.press(screen.getByRole('button', { name: /18 años o más/ }));
  };

  test.each([
    ['612 345 678', '+34612345678'],
    ['0034 612-345-678', '+34612345678'],
    ['+33 6 12 34 56 78', '+33612345678'],
  ])('el número %s se envía como %s', async (typed, sent) => {
    const calls = mockServer({ '/v1/auth/otp/start': [challenge] });
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), typed);
    await fireEvent.press(next());
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
    expect(calls.find((c) => c.path.endsWith('/start'))!.body).toEqual({
      contact: { channel: 'phone', destination: sent },
      language: 'es',
    });
  });

  test('explica qué falla en lo escrito al salir del campo', async () => {
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    const field = screen.getByLabelText('Número de teléfono');
    await fireEvent.changeText(field, '12345');
    expect(screen.queryByText(/Revisa el número/)).toBeNull();
    await fireEvent(field, 'blur');
    expect(screen.getByText(/Revisa el número/)).toBeTruthy();
  });

  test('también lo explica tras una pausa, sin salir del campo', async () => {
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '12345');
    expect(await screen.findByText(/Revisa el número/, {}, { timeout: 4000 })).toBeTruthy();
  });

  test('solo ofrece los canales por los que el servidor puede enviar', async () => {
    mockServer({ '/v1/auth/methods': [{ channels: ['email'] }] });
    await renderRouter(routes(), { initialUrl: '/registro' });
    expect(await screen.findByPlaceholderText('marta@ejemplo.com')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teléfono' })).toBeNull();
  });

  test('si el código no se ha podido enviar lo dice y no avanza', async () => {
    mockServer({ '/v1/auth/otp/start': [serverFailure(503, 'DELIVERY_FAILED')] });
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '612345678');
    await fireEvent.press(next());
    expect(await screen.findByText(/No hemos podido enviarte el código/)).toBeTruthy();
    expect(screen).toHavePathname('/entrar-con-codigo');
  });

  test('una respuesta tardía no cambia de pantalla a quien ha vuelto atrás (ESP9-06)', async () => {
    let answer = () => undefined as void;
    global.fetch = jest.fn((url: string) =>
      url.endsWith('/otp/start')
        ? new Promise((resolve) => {
            answer = () => resolve({ ok: true, status: 200, json: async () => challenge });
          })
        : Promise.resolve({ ok: true, status: 204, json: async () => null }),
    ) as unknown as typeof fetch;
    await renderRouter(routes(), { initialUrl: '/' });
    await act(async () => router.push('/entrar-con-codigo'));
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '612345678');
    await fireEvent.press(next());
    await act(async () => router.back());
    await act(async () => answer());
    expect(screen).toHavePathname('/');
    expect(useAccessFlow.getState().challengeId).toBeNull();
  });

  test('si el código sale con otra pantalla abierta encima, se pide al volver (REG10-04)', async () => {
    mockServer({});
    const quick = global.fetch;
    let answer = () => undefined as void;
    await renderRouter(routes(), { initialUrl: '/registro' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '612345678');
    await acceptAll();
    global.fetch = jest.fn((...args: Parameters<typeof fetch>) =>
      String(args[0]).endsWith('/otp/start')
        ? new Promise((resolve) => {
            const response = { ok: true, status: 200, json: async () => challenge };
            answer = () => resolve(response as Response);
          })
        : quick(...args),
    ) as unknown as typeof fetch;
    await fireEvent.press(next());
    await act(async () => router.push('/recuperar'));
    await act(async () => answer());
    expect(screen).toHavePathname('/recuperar');
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
  });

  test('si el servidor falla, el código escrito se queda (ESP9-08)', async () => {
    mockServer({
      '/v1/auth/otp/start': [challenge],
      '/v1/auth/otp/verify': [serverFailure(502, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '612345678');
    await fireEvent.press(next());
    const field = await screen.findByLabelText('Código de verificación');
    await fireEvent.changeText(field, '123456');
    expect(await screen.findByText(/Algo ha ido mal/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar' })).toBeEnabled();
  });

  test('con el servidor arrancando dice por qué tarda, y al final que no contesta (ESP9-05)', async () => {
    global.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
    await renderRouter(routes(), { initialUrl: '/entrar-con-codigo' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '612345678');
    jest.useFakeTimers();
    await fireEvent.press(next());
    await act(async () => jest.advanceTimersByTimeAsync(6_000));
    expect(screen.getByText(/Estamos arrancando el servidor/)).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync(70_000));
    expect(screen.queryByText(/Estamos arrancando el servidor/)).toBeNull();
    expect(screen.getByText(/está tardando en contestar/)).toBeTruthy();
    jest.useRealTimers();
  });

  test('reenviar en un alta conserva los Términos, y el código se comprueba solo', async () => {
    const calls = mockServer({
      '/v1/auth/otp/start': [
        { ...challenge, resendAfterSeconds: 0 },
        { ...challenge, challengeId: 'segundo-reto-0123456789' },
      ],
      '/v1/auth/otp/verify': [
        authenticated({ ...TEST_ACCOUNT, username: null, displayName: null }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/registro' });
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '612345678');
    await acceptAll();
    await fireEvent.press(next());
    await fireEvent.press(await screen.findByRole('button', { name: 'Reenviar el código' }));
    expect(await screen.findByText(/Te hemos enviado un código nuevo/)).toBeTruthy();
    expect(screen.getByText(/Reenviar en 0:4/)).toBeTruthy();
    const [first, second] = calls.filter((c) => c.path.endsWith('/start'));
    expect(second!.body).toEqual(first!.body);
    expect(second!.body).toMatchObject({ termsVersion: '2026-12', adultConfirmed: true });

    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '123456');
    await waitFor(() => expect(screen).toHavePathname('/usuario'));
    expect(calls.at(-1)!.body).toMatchObject({ challengeId: 'segundo-reto-0123456789' });
  });

  test('quien dejó el alta a medias sigue por el nombre de usuario', async () => {
    signedIn();
    useSession.setState({ account: { ...TEST_ACCOUNT, username: null, displayName: null } });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(screen).toHavePathname('/usuario'));
  });
});

describe('Seguridad (NUC-04, NUC-13)', () => {
  beforeEach(signedIn);

  test('lista las sesiones y cierra las demás', async () => {
    const sessions = [
      {
        id: '01900000-0000-7000-8000-00000000000a',
        deviceName: 'iPhone',
        platform: 'ios',
        createdAt: TEST_TOKENS.accessExpiresAt,
        lastSeenAt: TEST_TOKENS.accessExpiresAt,
        current: true,
      },
      {
        id: '01900000-0000-7000-8000-00000000000b',
        deviceName: 'MacBook Air',
        platform: 'desktop',
        createdAt: TEST_TOKENS.accessExpiresAt,
        lastSeenAt: TEST_TOKENS.accessExpiresAt,
        current: false,
      },
    ];
    const calls = mockServer({ '/v1/account/sessions': [sessions, [sessions[0]]] });
    await renderRouter(routes(), { initialUrl: '/seguridad/sesiones' });
    expect(await screen.findByText('MacBook Air')).toBeTruthy();
    expect(screen.getByText('Ahora · Este dispositivo')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar todas las demás' }));
    await waitFor(() => expect(screen.queryByText('MacBook Air')).toBeNull());
    expect(calls.map((c) => c.path)).toContain('/v1/account/sessions');
  });

  test('la contraseña de dos pasos exige 12 caracteres y que coincidan', async () => {
    await renderRouter(routes(), { initialUrl: '/seguridad/dos-pasos' });
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'corta1');
    // El botón se puede tocar y dice qué falta; no manda nada.
    const calls = mockServer({});
    await fireEvent.press(screen.getByRole('button', { name: 'Activar' }));
    expect(
      screen.getByText('Mínimo 12 caracteres. Una frase fácil de recordar sirve.'),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.changeText(screen.getByLabelText('Repite la contraseña'), 'castillo-gardeny-2');
    expect(screen.getByText('Las contraseñas no coinciden.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Activar' }));
    expect(calls.filter((c) => c.path === '/v1/account/second-factor')).toEqual([]);
  });
});

describe('Volver a la bienvenida', () => {
  test('si el servidor ha cerrado la sesión, se dice', async () => {
    await signedOut();
    useSession.setState({ expelled: true });
    await renderRouter(routes(), { initialUrl: '/' });
    expect(await screen.findByText(/Se ha cerrado tu sesión en este dispositivo/)).toBeTruthy();
    await useSession.getState().signIn(TEST_TOKENS, TEST_ACCOUNT);
    expect(useSession.getState().expelled).toBe(false);
  });
});

describe('Sesión guardada en el móvil (ROB-23b)', () => {
  test('al abrir sin conexión se recupera la cuenta guardada, y al cerrar sesión se borra', async () => {
    await useSession.getState().signIn(TEST_TOKENS, TEST_ACCOUNT);
    useSession.setState({ status: 'loading', account: null, tokens: null, accountFresh: false });
    await useSession.getState().restore();
    // Vale para abrir, pero no está al día: se vuelve a pedir al servidor en cuanto hay red.
    expect(useSession.getState()).toMatchObject({
      status: 'signedIn',
      account: { id: TEST_ACCOUNT.id },
      accountFresh: false,
    });
    await useSession.getState().signOut();
    await useSession.getState().restore();
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', account: null });
  });
});
