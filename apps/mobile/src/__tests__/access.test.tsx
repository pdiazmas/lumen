import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import {
  mockServer,
  routes,
  signedIn,
  signedOut,
  TEST_ACCOUNT,
  TEST_TOKENS,
} from '@/testing/router';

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

  test('no deja continuar sin teléfono válido, términos y mayoría de edad', async () => {
    await renderRouter(routes(), { initialUrl: '/registro' });
    const next = screen.getByRole('button', { name: 'Continuar' });
    expect(next.props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Número de teléfono'), '+34 612 345 678');
    await fireEvent.press(screen.getByRole('checkbox', { name: /Acepto los Términos/ }));
    expect(
      screen.getByRole('button', { name: 'Continuar' }).props.accessibilityState.disabled,
    ).toBe(true);
    await fireEvent.press(screen.getByRole('checkbox', { name: /18 años o más/ }));
    expect(
      screen.getByRole('button', { name: 'Continuar' }).props.accessibilityState.disabled,
    ).toBe(false);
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
    await fireEvent.press(screen.getByRole('checkbox', { name: /Acepto los Términos/ }));
    await fireEvent.press(screen.getByRole('checkbox', { name: /18 años o más/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
    expect(calls[0]!.body).toEqual({
      contact: { channel: 'phone', destination: '+34612345678' },
      termsVersion: '2026-12',
      adultConfirmed: true,
    });
    expect(screen.getByText(/Caduca en 10 minutos/)).toBeTruthy();
    expect(screen.getByText('LUMEN nunca te pedirá este código')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Verificar' }));
    await waitFor(() => expect(screen).toHavePathname('/usuario'));
    expect(calls[1]!.body).toMatchObject({ code: '123456', device: { platform: 'ios' } });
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
    await fireEvent.press(screen.getByRole('button', { name: 'Email' }));
    await fireEvent.changeText(
      screen.getByPlaceholderText('marta@ejemplo.com'),
      'marta@ejemplo.com',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen).toHavePathname('/codigo'));
    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '000000');
    await fireEvent.press(screen.getByRole('button', { name: 'Verificar' }));
    expect(await screen.findByText('El código no es correcto.')).toBeTruthy();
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
    await fireEvent.press(screen.getByRole('button', { name: 'Verificar' }));
    expect(await screen.findByText(/aún no tiene cuenta/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(screen).toHavePathname('/registro'));
    expect(await screen.findByDisplayValue('+34612345678')).toBeTruthy();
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

  test('la contraseña de dos pasos exige 12 caracteres con letras y números y que coincidan', async () => {
    await renderRouter(routes(), { initialUrl: '/seguridad/dos-pasos' });
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'corta1');
    expect(screen.getByRole('button', { name: 'Activar' }).props.accessibilityState.disabled).toBe(
      true,
    );
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.changeText(screen.getByLabelText('Repite la contraseña'), 'castillo-gardeny-2');
    expect(screen.getByText('Las contraseñas no coinciden.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Repite la contraseña'), 'castillo-gardeny-1');
    expect(screen.getByRole('button', { name: 'Activar' }).props.accessibilityState.disabled).toBe(
      false,
    );
  });
});
