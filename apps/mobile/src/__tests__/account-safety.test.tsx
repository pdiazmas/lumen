import { NOTIFICATION_DEFAULTS, RECOVERY_WAIT_SECONDS } from '@lumen/contracts';
import { privacyApi } from '@/api/privacy';
import { safetyApi } from '@/api/safety';
import { signOutHere } from '@/api/signOutHere';
import { acceptPendingInvite, usePendingInvite } from '@/features/plus/pendingInvite';
import { finishOnboarding, rememberStep, resumeAt } from '@/state/onboarding';
import { restorePreferences, usePreferences } from '@/state/preferences';
import { authedRequest, useSession } from '@/state/session';
import { recoveryStorage, tokenStorage } from '@/state/tokenStorage';
import { useAccessFlow } from '@/state/accessFlow';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  mockServer,
  routes,
  serverFailure,
  signedIn,
  signedOut,
  TEST_ACCOUNT,
  TEST_TOKENS,
} from '@/testing/router';

/** Método y ruta de cada petición: `mockServer` solo guarda la ruta y el cuerpo. */
const requests = () =>
  (global.fetch as unknown as jest.Mock).mock.calls.map(
    ([url, init]: [string, { method: string }]) => `${init.method} ${new URL(url).pathname}`,
  );
const authenticated = { status: 'authenticated', created: false, account: TEST_ACCOUNT };
const OTHER = '01900000-0000-7000-8000-0000000000aa';
const RECOVERY = 'r'.repeat(43);
const at = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

describe('Entrar con dos pasos (NUC-04)', () => {
  beforeEach(signedOut);
  async function submitPassword() {
    useAccessFlow
      .getState()
      .setPending({ id: 'pendiente-0123456789', hint: null, username: 'martasoler' });
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
  }

  test('enseña la pista, manda la contraseña con su inicio y si no vale no abre sesión', async () => {
    useAccessFlow.getState().setPending({
      id: 'pendiente-0123456789',
      hint: 'el castillo',
      username: 'martasoler',
    });
    const calls = mockServer({
      '/v1/auth/second-factor': [serverFailure(401, 'INVALID_CREDENTIALS')],
    });
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    expect(screen.getByText('Pista: el castillo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() =>
      expect(calls).toEqual([
        {
          path: '/v1/auth/second-factor',
          body: { pendingId: 'pendiente-0123456789', password: 'castillo-gardeny-1' },
        },
      ]),
    );
    expect(screen).toHavePathname('/dos-pasos');
    // Al fallar es cuando hace falta la pista (USO8-06).
    expect(screen.getByText('Pista: el castillo')).toBeTruthy();
    expect(useSession.getState().status).toBe('signedOut');
    // Quien la ha olvidado llega a recuperarla con su @usuario ya escrito (PER6-01).
    await fireEvent.press(screen.getByRole('button', { name: 'He olvidado la contraseña' }));
    expect(useAccessFlow.getState().username).toBe('martasoler');
  });

  test('con la contraseña buena entra, sin quedarse en blanco (UI-01)', async () => {
    mockServer({
      '/v1/auth/second-factor': [{ ...authenticated, tokens: TEST_TOKENS }],
    });
    await submitPassword();
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
    expect(useAccessFlow.getState().pending).toBeNull();
  });

  test('con la cuenta congelada lleva a reactivarla, no a Inicio (SEG-103)', async () => {
    const account = { ...TEST_ACCOUNT, status: 'frozen', frozenAt: at(-60), secondFactor: true };
    mockServer({
      '/v1/auth/second-factor': [{ ...authenticated, account, tokens: TEST_TOKENS }],
      '/v1/account/sessions': [[]],
    });
    await submitPassword();
    await waitFor(() => expect(screen).toHavePathname('/congelada'));
  });

  test('agotados los intentos ofrece empezar de nuevo', async () => {
    mockServer({ '/v1/auth/second-factor': [serverFailure(410, 'CHALLENGE_EXPIRED')] });
    await submitPassword();
    await fireEvent.press(await screen.findByRole('button', { name: 'Empezar de nuevo' }));
    await waitFor(() => expect(screen).toHavePathname('/entrar'));
  });

  test('sin un inicio a medias la pantalla no se abre', async () => {
    await renderRouter(routes(), { initialUrl: '/dos-pasos' });
    await waitFor(() => expect(screen).toHavePathname('/'));
  });
});

describe('Espera de la recuperación (NUC-14)', () => {
  beforeEach(async () => {
    signedOut();
    await recoveryStorage.save({ recoveryId: RECOVERY });
  });
  afterEach(() => recoveryStorage.clear());

  test('mientras dura la espera no ofrece entrar', async () => {
    mockServer({
      '/v1/recovery/status': [{ status: 'waiting', readyAt: at(RECOVERY_WAIT_SECONDS) }],
    });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    expect(await screen.findByText(/Podrás entrar a partir del/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Entrar' })).toBeNull();
  });

  test('se vuelve a ella desde «No puedo entrar» (COD-02)', async () => {
    mockServer({ '/v1/recovery/status': [{ status: 'waiting', readyAt: at(3600) }] });
    await renderRouter(routes(), { initialUrl: '/recuperar' });
    await fireEvent.press(await screen.findByText('Continuar la recuperación'));
    await waitFor(() => expect(screen).toHavePathname('/recuperar/espera'));
  });

  test('sin red no dice que no hay ninguna (COD-03)', async () => {
    mockServer({ '/v1/recovery/status': [serverFailure(500, 'INTERNAL')] });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    expect(await screen.findByText('No se ha podido cargar')).toBeTruthy();
    expect(screen.queryByText(/No hay ninguna recuperación/)).toBeNull();
  });

  test('al terminar abre la sesión y olvida el identificador secreto', async () => {
    const calls = mockServer({
      '/v1/recovery/status': [{ status: 'ready', readyAt: at(0) }],
      '/v1/recovery/finish': [{ ...authenticated, tokens: TEST_TOKENS }],
    });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(useSession.getState().status).toBe('signedIn'));
    expect(calls.find((c) => c.path === '/v1/recovery/finish')?.body).toMatchObject({
      recoveryId: RECOVERY,
      device: { platform: 'ios' },
    });
    // La cuenta sigue con el contacto de antes: se ofrece cambiarlo.
    await waitFor(() => expect(screen).toHavePathname('/ajustes/contacto'));
    expect(await recoveryStorage.load()).toBeNull();
  });

  test('cerrada por moderación, lleva a su pantalla y no a cambiar el contacto', async () => {
    const account = { ...TEST_ACCOUNT, status: 'closed' };
    mockServer({
      '/v1/recovery/status': [{ status: 'ready', readyAt: at(0) }],
      '/v1/recovery/finish': [{ ...authenticated, account, tokens: TEST_TOKENS }],
      '/v1/account': [account],
    });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(screen).toHavePathname('/cerrada'));
  });

  test('si el servidor no deja terminar, el identificador se conserva para reintentar', async () => {
    mockServer({
      '/v1/recovery/status': [{ status: 'ready', readyAt: at(0) }],
      '/v1/recovery/finish': [serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(requests()).toContain('POST /v1/recovery/finish'));
    expect(await recoveryStorage.load()).toEqual({ recoveryId: RECOVERY });
    expect(useSession.getState().status).toBe('signedOut');
  });

  test('si la foto la mira una persona, se dice que espera sin fecha', async () => {
    mockServer({ '/v1/recovery/status': [{ status: 'waiting', readyAt: null }] });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    expect(await screen.findByText('Lo está mirando una persona')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Comprobar' })).toBeTruthy();
  });

  test('una recuperación rechazada lo dice y no deja entrar', async () => {
    mockServer({ '/v1/recovery/status': [{ status: 'rejected', readyAt: null }] });
    await renderRouter(routes(), { initialUrl: '/recuperar/espera' });
    expect(await screen.findByText('No hemos podido comprobar que eres tú.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Entrar' })).toBeNull();
  });
});

describe('Seguridad: lo que se manda al servidor (NUC-13, NUC-14, NUC-25)', () => {
  beforeEach(signedIn);

  test('si alguien recupera tu cuenta se avisa y se puede cancelar', async () => {
    mockServer({
      '/v1/account': [TEST_ACCOUNT, TEST_ACCOUNT],
      '/v1/account/sessions': [[], []],
      '/v1/account/recovery': [
        { pending: true, readyAt: at(3600) },
        null, // la respuesta de cancelar
        { pending: false, readyAt: null },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad' });
    expect(await screen.findByText('Alguien está recuperando tu cuenta')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar la recuperación' }));
    await waitFor(() =>
      expect(screen.queryByText('Alguien está recuperando tu cuenta')).toBeNull(),
    );
    expect(requests()).toContain('DELETE /v1/account/recovery');
  });

  const session = (last: string, deviceName: string, current: boolean) => ({
    id: `01900000-0000-7000-8000-00000000000${last}`,
    deviceName,
    platform: 'ios',
    createdAt: TEST_TOKENS.accessExpiresAt,
    lastSeenAt: TEST_TOKENS.accessExpiresAt,
    current,
  });

  test('cerrar una sesión borra esa, y la de este móvil no se puede cerrar aquí', async () => {
    const all = [session('a', 'iPhone', true), session('b', 'iPad', false)];
    mockServer({
      '/v1/account/sessions': [all, [all[0]]],
      // Ya se había cerrado en otro dispositivo: no es un fallo (APA8-09).
      [`/v1/account/sessions/${all[1]!.id}`]: [serverFailure(404, 'NOT_FOUND')],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/sesiones' });
    await screen.findByText('iPad');
    const closing = screen.getAllByRole('button', { name: /^Cerrar la sesión de/ });
    expect(closing).toHaveLength(1);
    await fireEvent.press(closing[0]!);
    await waitFor(() => expect(screen.queryByText('iPad')).toBeNull());
    expect(screen.queryByText(/Algo ha ido mal/)).toBeNull();
    expect(requests()).toEqual([
      'GET /v1/account/sessions',
      `DELETE /v1/account/sessions/${all[1]!.id}`,
      'GET /v1/account/sessions',
    ]);
  });

  test('«Cerrar todas las demás» las cierra en el servidor', async () => {
    const all = [session('a', 'iPhone', true), session('b', 'iPad', false)];
    mockServer({ '/v1/account/sessions': [all, null, [all[0]]] });
    await renderRouter(routes(), { initialUrl: '/seguridad/sesiones' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar todas las demás' }));
    await waitFor(() => expect(screen.queryByText('iPad')).toBeNull());
    expect(requests()).toContain('DELETE /v1/account/sessions');
  });

  test.each([
    ['congelar', () => safetyApi.freeze(), 'POST /v1/account/freeze'],
    ['desbloquear', () => safetyApi.unblock(OTHER), `DELETE /v1/blocks/${OTHER}`],
    ['borrar la cuenta', () => privacyApi.deleteAccount(), 'DELETE /v1/account'],
    [
      'guardar los avisos',
      () => safetyApi.setNotificationPrefs(NOTIFICATION_DEFAULTS),
      'PUT /v1/notification-preferences',
    ],
  ])('%s usa el método que espera el servidor', async (_name, act, expected) => {
    mockServer({ '/v1/notification-preferences': [NOTIFICATION_DEFAULTS] });
    await act();
    expect(requests()).toEqual([expected]);
  });

  test('quitar una passkey pide el código si el servidor lo exige y luego la quita', async () => {
    const passkey = {
      id: 'k'.repeat(22),
      name: 'MacBook',
      createdAt: '2026-12-20T10:00:00.000Z',
      lastUsedAt: null,
    };
    mockServer({
      '/v1/account': [TEST_ACCOUNT],
      '/v1/account/passkeys': [[passkey], []],
      [`/v1/account/passkeys/${passkey.id}`]: [serverFailure(403, 'CONFIRMATION_REQUIRED')],
      '/v1/account/confirmation': [
        {
          challengeId: 'c'.repeat(32),
          expiresAt: at(600),
          resendAfterSeconds: 45,
          channel: 'phone',
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/passkeys' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Eliminar passkey MacBook' }));
    // Un toque no la elimina, y menos si es la única.
    expect(await screen.findByText(/Es la única que tienes/)).toBeTruthy();
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Eliminar passkey MacBook' }).at(-1)!,
    );
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.queryByText('MacBook')).toBeNull());
    const remove = `DELETE /v1/account/passkeys/${passkey.id}`;
    expect(requests().filter((r) => r === remove)).toHaveLength(2);
  });

  // La segunda: ya se reactivó, pero la respuesta se perdió (APA8-02).
  test.each([
    ['', []],
    [' aunque la respuesta se pierda', [serverFailure(409, 'CONFLICT')]],
  ])('reactivar pide un selfie nuevo y después la contraseña%s (NUC-25)', async (_, answer) => {
    const active = { ...TEST_ACCOUNT, secondFactor: true };
    const frozen = { ...active, status: 'frozen' };
    useSession.setState({ account: { ...frozen, frozenAt: at(-60) } as never });
    const sessionId = 'fake_sesion_123456';
    const calls = mockServer({
      '/v1/identity-verification': [{ sessionId }],
      [`/v1/identity-verification/${sessionId}/complete`]: [{ verification: 'approved' }],
      '/v1/account': [active, active],
      '/v1/account/unfreeze': answer,
    });
    await renderRouter(routes(), { initialUrl: '/reactivar' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    await fireEvent.changeText(await screen.findByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Reactivar la cuenta' }));
    await waitFor(() => expect(useSession.getState().account?.status).toBe('active'));
    expect(calls.find((c) => c.path === '/v1/account/unfreeze')?.body).toEqual({
      verificationSessionId: sessionId,
      proof: { kind: 'password', password: 'castillo-gardeny-1' },
    });
  });

  test('un selfie que no se aprueba no deja pasar a la contraseña', async () => {
    useSession.setState({
      account: { ...TEST_ACCOUNT, status: 'frozen', frozenAt: at(-60), secondFactor: true },
    });
    const sessionId = 'fake_sesion_123456';
    mockServer({
      '/v1/identity-verification': [{ sessionId }],
      [`/v1/identity-verification/${sessionId}/complete`]: [{ verification: 'rejected' }],
    });
    await renderRouter(routes(), { initialUrl: '/reactivar' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    await waitFor(() =>
      expect(requests()).toContain(`POST /v1/identity-verification/${sessionId}/complete`),
    );
    expect(screen.queryByLabelText('Contraseña')).toBeNull();
    expect(requests()).not.toContain('POST /v1/account/unfreeze');
  });
});

describe('Salidas cuando algo no sirve en este dispositivo', () => {
  beforeEach(signedIn);

  test('con el contacto cambiado hace poco, la recuperación la para soporte', async () => {
    mockServer({
      '/v1/account': [TEST_ACCOUNT],
      '/v1/account/sessions': [[]],
      '/v1/account/recovery': [{ pending: true, readyAt: at(3600), canCancel: false }],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad' });
    expect(await screen.findByText(/no se puede cancelar desde aquí/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancelar la recuperación' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Hablar con soporte' }));
    await waitFor(() => expect(screen).toHavePathname('/ayuda/nuevo'));
  });

  test('sin la passkey a mano, reactivar lleva a recuperar con el documento', async () => {
    useSession.setState({
      account: { ...TEST_ACCOUNT, status: 'frozen', frozenAt: at(-60), passkeys: 1 },
    });
    const sessionId = 'fake_sesion_123456';
    mockServer({
      '/v1/identity-verification': [{ sessionId }],
      [`/v1/identity-verification/${sessionId}/complete`]: [{ verification: 'approved' }],
      '/v1/account/sessions': [[]],
    });
    await renderRouter(routes(), { initialUrl: '/reactivar' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Recuperar con mi documento' }),
    );
    const [confirm] = screen.getAllByRole('button', { name: 'Recuperar con mi documento' });
    await fireEvent.press(confirm!);
    await waitFor(() => expect(useSession.getState().status).toBe('signedOut'));
    expect(screen).toHavePathname('/recuperar/identidad');
    // Ya lo sabemos: no se le vuelve a pedir.
    expect(await screen.findByDisplayValue(TEST_ACCOUNT.username!)).toBeTruthy();
  });

  test('solo con passkey, congelar avisa de que puede estar en el móvil perdido', async () => {
    useSession.setState({ account: { ...TEST_ACCOUNT, passkeys: 1 } });
    mockServer({ '/v1/account': [{ ...TEST_ACCOUNT, passkeys: 1 }] });
    await renderRouter(routes(), { initialUrl: '/seguridad/emergencia' });
    expect(screen.getByText('¿Tu passkey está en el móvil perdido?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activar dos pasos' })).toBeTruthy();
  });
});

describe('Dos pasos en Seguridad (NUC-04)', () => {
  beforeEach(signedIn);

  test('al activarlos la cuenta queda al día y ya se puede congelar (COD-01)', async () => {
    mockServer({ '/v1/account': [TEST_ACCOUNT, { ...TEST_ACCOUNT, secondFactor: true }] });
    await renderRouter(routes(), { initialUrl: '/seguridad/dos-pasos' });
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.changeText(screen.getByLabelText('Repite la contraseña'), 'castillo-gardeny-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Activar' }));
    await waitFor(() => expect(useSession.getState().account?.secondFactor).toBe(true));
    expect(requests()).toContain('PUT /v1/account/second-factor');
  });

  test('activos se ven como activos y se pueden quitar, con código si hace falta (COD-13)', async () => {
    useSession.setState({ account: { ...TEST_ACCOUNT, secondFactor: true } });
    mockServer({ '/v1/account': [{ ...TEST_ACCOUNT, secondFactor: true }, TEST_ACCOUNT] });
    await renderRouter(routes(), { initialUrl: '/seguridad/dos-pasos' });
    expect(screen.getByText('Está activada')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar los dos pasos' }));
    const buttons = screen.getAllByRole('button', { name: 'Quitar los dos pasos' });
    await fireEvent.press(buttons.at(-1)!);
    await waitFor(() => expect(requests()).toContain('DELETE /v1/account/second-factor'));
    await waitFor(() => expect(useSession.getState().account?.secondFactor).toBe(false));
  });
});

describe('Correo y teléfono (USO-03)', () => {
  beforeEach(signedIn);
  const phone = { channel: 'phone', destination: '+34612345678' };
  const email = { channel: 'email', destination: 'marta@example.com' };
  const methods = { channels: ['phone', 'email'] };

  test('añadir el correo pide su código y vuelve con él puesto', async () => {
    const calls = mockServer({
      '/v1/auth/methods': [methods, methods],
      '/v1/account/contacts': [
        { contacts: [phone] },
        { challengeId: 'c'.repeat(32), expiresAt: at(600), resendAfterSeconds: 45 },
        { contacts: [phone, email] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/contacto' });
    await fireEvent.press(await screen.findByText('Sin añadir'));
    await fireEvent.changeText(
      await screen.findByLabelText('Correo electrónico'),
      'marta@example.com',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Verificar' }));
    expect(await screen.findByText('marta@example.com')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/account/contacts/verify')?.body).toMatchObject({
      challengeId: 'c'.repeat(32),
      code: '123456',
    });
  });

  test('con uno solo no se ofrece quitarlo', async () => {
    mockServer({
      '/v1/auth/methods': [methods],
      '/v1/account/contacts': [{ contacts: [phone] }],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/contacto' });
    await screen.findByText(phone.destination);
    expect(screen.queryByRole('button', { name: 'Quitar el teléfono' })).toBeNull();
  });
});

describe('Alta a medias (COD-14)', () => {
  beforeEach(signedIn);
  afterEach(finishOnboarding);

  test('al volver a abrir la app sigue en el paso que quedó pendiente', async () => {
    await rememberStep('/modos');
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname('/modos'));
  });

  test('cerrar sesión lo olvida: no es de la siguiente persona', async () => {
    await rememberStep('/modos');
    await useSession.getState().signOut();
    await waitFor(async () => expect(await resumeAt()).toBe('/inicio'));
  });
});

const CURRENT_SESSION = {
  id: '0193e6f0-0000-7000-8000-0000000000aa',
  deviceName: 'iPhone',
  platform: 'ios',
  createdAt: '2026-12-25T10:00:00.000Z',
  lastSeenAt: '2026-12-25T10:00:00.000Z',
  current: true,
};

describe('Cerrar sesión', () => {
  test('con la red colgada se cierra igualmente en unos segundos (ROB-22)', async () => {
    signedIn();
    jest.useFakeTimers();
    global.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
    const done = signOutHere();
    await jest.advanceTimersByTimeAsync(4_000);
    await done;
    jest.useRealTimers();
    expect(useSession.getState().status).toBe('signedOut');
  });

  test('si el servidor contesta después de salir, la sesión se cierra igual en él (ESP9-10)', async () => {
    signedIn();
    const calls = mockServer({
      '/v1/account/sessions': [serverFailure(401, 'UNAUTHENTICATED'), [CURRENT_SESSION]],
      '/v1/auth/refresh': [{ ...TEST_TOKENS, accessToken: 'b'.repeat(43) }],
    });
    const quick = global.fetch;
    let wake = () => undefined as void;
    const asleep = new Promise<void>((resolve) => (wake = resolve));
    global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
      await asleep;
      return quick(...args);
    });
    jest.useFakeTimers();
    const done = signOutHere();
    await jest.advanceTimersByTimeAsync(4_000);
    await done;
    jest.useRealTimers();
    expect(calls).toEqual([]);
    wake();
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe(`/v1/account/sessions/${CURRENT_SESSION.id}`),
    );
    expect(useSession.getState().status).toBe('signedOut');
  });
});

describe('Elegir el nombre de usuario (NUC-02)', () => {
  beforeEach(() => {
    signedIn();
    useSession.setState({ account: { ...TEST_ACCOUNT, username: null, displayName: null } });
  });
  const next = () => screen.getByRole('button', { name: 'Continuar' });

  test('si no se puede comprobar deja seguir, y el nombre visible reservado se dice en su campo', async () => {
    mockServer({
      '/v1/account/username-availability/martasoler': [serverFailure(500, 'INTERNAL')],
      '/v1/account/username': [serverFailure(400, 'VALIDATION_FAILED')],
    });
    await renderRouter(routes(), { initialUrl: '/usuario' });
    await fireEvent.changeText(screen.getByLabelText('Nombre visible'), 'Soporte técnico');
    await fireEvent.changeText(screen.getByLabelText('Nombre de usuario'), 'martasoler');
    await waitFor(() => expect(next()).toBeEnabled());
    await fireEvent.press(next());
    expect(await screen.findByText('Ese nombre está reservado. Prueba con otro.')).toBeTruthy();
  });

  test('uno ocupado no deja continuar; uno libre se guarda y sigue el alta', async () => {
    const calls = mockServer({
      '/v1/account/username-availability/martasoler': [{ available: false }],
      '/v1/account/username-availability/marta.lleida': [{ available: true }],
      '/v1/account': [TEST_ACCOUNT],
    });
    await renderRouter(routes(), { initialUrl: '/usuario' });
    await fireEvent.changeText(screen.getByLabelText('Nombre visible'), 'Marta Soler');
    await fireEvent.changeText(screen.getByLabelText('Nombre de usuario'), 'MartaSoler');
    expect(await screen.findByText('No disponible. Prueba con otro.')).toBeTruthy();
    expect(next()).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Nombre de usuario'), 'marta.lleida');
    await waitFor(() => expect(next()).toBeEnabled());
    await fireEvent.press(next());
    await waitFor(() => expect(screen).toHavePathname('/pilares'));
    expect(calls).toContainEqual({
      path: '/v1/account/username',
      body: { username: 'marta.lleida', displayName: 'Marta Soler' },
    });
  });
});

describe('Lo que se guarda en el móvil', () => {
  test('sin red al renovar se reintenta una vez y no se cierra la sesión (ROB-20)', async () => {
    signedIn();
    const urls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
      urls.push(new URL(url).pathname);
      if (url.endsWith('/v1/auth/refresh')) throw new TypeError('Network request failed');
      return {
        ok: false,
        status: 401,
        json: async () => ({ error: { code: 'UNAUTHENTICATED', message: '' } }),
      };
    }) as unknown as typeof fetch;
    await expect(authedRequest('/v1/account')).rejects.toMatchObject({ code: 'NETWORK' });
    expect(urls).toEqual(['/v1/account', '/v1/auth/refresh', '/v1/auth/refresh']);
    expect(useSession.getState().status).toBe('signedIn');
  });

  test('los tokens renovados quedan guardados y cerrar sesión los borra', async () => {
    signedIn();
    const renewed = { ...TEST_TOKENS, accessToken: 'acceso-renovado-0123456789' }; // gitleaks:allow
    mockServer({
      '/v1/account': [serverFailure(401, 'UNAUTHENTICATED')],
      '/v1/auth/refresh': [renewed],
    });
    await authedRequest('/v1/account');
    expect(await tokenStorage.load()).toEqual(renewed);
    await useSession.getState().signOut();
    expect(await tokenStorage.load()).toBeNull();
  });

  test('el idioma y el tema elegidos siguen al volver a abrir la app (NFR-14)', async () => {
    await restorePreferences();
    usePreferences.getState().setTheme('light');
    usePreferences.getState().setDataSaver(true);
    usePreferences.getState().setAccessibility('highContrast', true);
    usePreferences.setState({ theme: 'dark' });
    usePreferences.getState().setTheme('light');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { usePreferences: reopened, restorePreferences: open } = await freshPreferences();
    expect(reopened.getState()).toMatchObject({ theme: 'dark', dataSaver: false });
    await open();
    expect(reopened.getState()).toMatchObject({
      theme: 'light',
      dataSaver: true,
      accessibility: { highContrast: true, captions: true },
    });
    usePreferences.setState({ theme: 'dark', dataSaver: false });
    usePreferences.getState().setAccessibility('highContrast', false);
  });

  test('la invitación no se pierde sin red y se olvida cuando el servidor contesta (COD-12)', async () => {
    signedIn();
    usePendingInvite.setState({ code: 'jordimas' });
    global.fetch = jest.fn(() =>
      Promise.reject(new TypeError('sin red')),
    ) as unknown as typeof fetch;
    await acceptPendingInvite();
    expect(usePendingInvite.getState().code).toBe('jordimas');
    mockServer({ '/v1/invitations/accept': [serverFailure(409, 'CONFLICT')] });
    await acceptPendingInvite();
    expect(usePendingInvite.getState().code).toBeNull();
  });

  test('el código de invitación se manda una sola vez', async () => {
    signedIn();
    usePendingInvite.setState({ code: 'jordimas' });
    const calls = mockServer({});
    await acceptPendingInvite();
    await acceptPendingInvite();
    expect(calls).toEqual([{ path: '/v1/invitations/accept', body: { code: 'jordimas' } }]);
  });
});

/** El módulo de preferencias recién cargado, como al abrir la app, con el mismo llavero. */
async function freshPreferences() {
  const store = require('expo-secure-store');
  let fresh!: typeof import('@/state/preferences');
  jest.isolateModules(() => {
    jest.doMock('expo-secure-store', () => store);
    fresh = require('@/state/preferences');
  });
  return fresh;
}
