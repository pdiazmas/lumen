import { CONSENT_PURPOSES, MODE_DEFAULTS, MODES } from '@lumen/contracts';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  mockServer,
  noAnswer,
  routes,
  serverFailure,
  signedIn,
  TEST_ACCOUNT,
} from '@/testing/router';
import * as Sharing from 'expo-sharing';
import { compiledModes, isCompiled } from '@/pillars/registry';
import { useSession } from '@/state/session';
import { finishOnboarding } from '@/state/onboarding';

// Un alta a medias en una prueba no manda a la siguiente a terminarla.
afterEach(finishOnboarding);

const modes = { modes: MODES.map((mode) => ({ mode, ...MODE_DEFAULTS[mode] })) };
const consents = (granted = false) => ({
  consents: CONSENT_PURPOSES.map((purpose) => ({
    purpose,
    granted: granted && purpose === 'cross_orders_food',
    version: '2026-12',
    decidedAt: null,
  })),
});

describe('Modos y privacidad (NUC-09, NUC-10)', () => {
  beforeEach(signedIn);

  test('al empezar se eligen los modos y se guardan todos', async () => {
    compileWith();
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/modos' });
    expect(!!screen.queryByRole('switch', { name: 'Trabajo' })).toBe(isCompiled('trabajo'));
    await fireEvent.press(screen.getByRole('switch', { name: 'Citas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen).toHavePathname('/consentimientos'));
    const modeCalls = calls.filter((c) => c.path.startsWith('/v1/modes'));
    const all = [
      ['/v1/modes/social', { enabled: true }],
      ['/v1/modes/dating', { enabled: true }],
      ['/v1/modes/work', { enabled: false }],
    ];
    // En test y main no hay Trabajo: su modo ni se ofrece ni se guarda (TRV-18).
    const compiled = all.filter(([path]) => compiledModes().some((m) => path === `/v1/modes/${m}`));
    expect(modeCalls.map((c) => [c.path, c.body])).toEqual(compiled);
  });

  test('en Citas el perfil solo lo ven personas verificadas y no se puede cambiar', async () => {
    compileWith();
    mockServer({ '/v1/modes': [modes], '/v1/consents': [consents()] });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    expect(await screen.findByText('Estás viendo los ajustes del modo Social.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Citas' }));
    expect(screen.getByText('Solo personas verificadas')).toBeTruthy();
    expect(screen.getByText('Perfil')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Perfil' })).toBeNull();
  });

  test('cambiar quién te escribe en Social abre las opciones y guarda la elegida', async () => {
    const calls = mockServer({ '/v1/modes': [modes, modes], '/v1/consents': [consents()] });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Quién puede escribirte/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Nadie' }));
    await waitFor(() =>
      expect(calls).toContainEqual({ path: '/v1/modes/social', body: { messages: 'nobody' } }),
    );
  });

  test('si se pierde la respuesta, enseña lo que de verdad ha quedado guardado (R6-02)', async () => {
    const off = {
      modes: modes.modes.map((m) => (m.mode === 'social' ? { ...m, enabled: false } : m)),
    };
    mockServer({
      '/v1/modes': [modes, off],
      '/v1/modes/social': [noAnswer()],
      '/v1/consents': [consents()],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    const enabled = async () =>
      (await screen.findAllByRole('switch'))[0]!.props.accessibilityState.checked;
    expect(await enabled()).toBe(true);
    await fireEvent.press((await screen.findAllByRole('switch'))[0]!);
    await waitFor(async () => expect(await enabled()).toBe(false));
  });

  test('un cruce pide permiso explícito antes de activarse', async () => {
    // El único cruce que hay es de Comida: sin ella no hay nada que preguntar.
    if (!isCompiled('comida')) return;
    const calls = mockServer({
      '/v1/modes': [modes],
      '/v1/consents': [consents(), consents(true), consents(true)],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    const cross = await screen.findByRole('switch', {
      name: 'Usar tus pedidos para recomendar restaurantes',
    });
    await fireEvent.press(cross);
    expect(screen.getByText('¿Usar tus pedidos para recomendarte restaurantes?')).toBeTruthy();
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Permitir' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/v1/consents',
        body: { decisions: [{ purpose: 'cross_orders_food', granted: true }] },
      }),
    );
  });
});

/** El código que manda el servidor antes de una acción delicada. */
const CHALLENGE = {
  challengeId: 'c'.repeat(32),
  expiresAt: '2026-12-24T10:10:00.000Z',
  resendAfterSeconds: 45,
  channel: 'email',
};

async function askToDelete() {
  await renderRouter(routes(), { initialUrl: '/privacidad/borrar' });
  await fireEvent.changeText(screen.getByLabelText('Escribe BORRAR para confirmar'), 'BORRAR');
  await fireEvent.press(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
}

describe('Consentimientos y centro de privacidad (NUC-17, NUC-23, NUC-24)', () => {
  beforeEach(signedIn);

  test('lo opcional empieza desactivado y se puede rechazar todo de un toque', async () => {
    const calls = mockServer({ '/v1/consents': [consents(), consents()] });
    await renderRouter(routes(), { initialUrl: '/consentimientos' });
    const ads = await screen.findByRole('switch', { name: 'Publicidad personalizada' });
    expect(ads.props.accessibilityState.checked).toBe(false);
    expect(
      screen.getByRole('switch', { name: 'Funcionamiento de la app' }).props.accessibilityState,
    ).toMatchObject({ checked: true, disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar todo lo opcional' }));
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
    expect(calls.filter((c) => c.path === '/v1/consents').at(-1)).toEqual({
      path: '/v1/consents',
      body: {
        decisions: [
          { purpose: 'analytics', granted: false },
          { purpose: 'ads', granted: false },
        ],
      },
    });
  });

  test('en el Centro de privacidad cada interruptor se guarda al momento, y si falla vuelve', async () => {
    const calls = mockServer({
      '/v1/consents': [consents(), consents(), serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/privacidad/consentimientos' });
    const ads = () => screen.getByRole('switch', { name: 'Publicidad personalizada' });
    await screen.findByRole('switch', { name: 'Publicidad personalizada' });
    await fireEvent.press(ads());
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        path: '/v1/consents',
        body: { decisions: [{ purpose: 'ads', granted: true }] },
      }),
    );
    expect(ads().props.accessibilityState.checked).toBe(true);
    await fireEvent.press(ads());
    await waitFor(() => expect(calls).toHaveLength(3));
    await waitFor(() => expect(ads().props.accessibilityState.checked).toBe(true));
  });

  test('el historial muestra cada respuesta con su versión', async () => {
    mockServer({
      '/v1/consents/history': [
        {
          history: [
            {
              purpose: 'terms',
              granted: true,
              version: '2026-12',
              decidedAt: '2026-12-12T10:00:00Z',
            },
            {
              purpose: 'analytics',
              granted: false,
              version: '2026-12',
              decidedAt: '2026-12-12T10:01:00Z',
            },
          ],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/privacidad/permisos' });
    expect(await screen.findByText('Términos y privacidad')).toBeTruthy();
    expect(screen.getByText(/Rechazado el .* · v2026-12/)).toBeTruthy();
  });

  test('borrar la cuenta exige escribir BORRAR y cierra la sesión', async () => {
    compileWith();
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/privacidad/borrar' });
    // Lo que se conserva se dice antes de borrar (PRI-12).
    for (const kept of [
      'Movimientos de dinero',
      'Pedidos',
      'Compras y ventas',
      'Contratos firmados',
    ])
      expect(screen.getByText(kept)).toBeTruthy();
    const del = () => screen.getByRole('button', { name: 'Borrar mi cuenta' });
    expect(del().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Escribe BORRAR para confirmar'), 'BORRAR');
    await fireEvent.press(del());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(calls).toEqual([{ path: '/v1/account', body: { confirm: true } }]);
  });

  test('si el servidor pide confirmar la identidad, se escribe el código y el borrado se repite (EST-60)', async () => {
    const calls = mockServer({
      '/v1/account': [serverFailure(403, 'CONFIRMATION_REQUIRED')],
      '/v1/account/confirmation': [CHALLENGE],
    });
    await askToDelete();
    expect(await screen.findByText(/código al correo de tu cuenta/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(calls.map((c) => c.path)).toEqual([
      '/v1/account',
      '/v1/account/confirmation',
      '/v1/account/confirmation/verify',
      '/v1/account',
    ]);
    expect(calls[2]?.body).toEqual({ challengeId: 'c'.repeat(32), code: '123456' });
  });

  test('cancelar mientras se comprueba el código no borra la cuenta (PRO9-01)', async () => {
    const calls = mockServer({
      '/v1/account': [serverFailure(403, 'CONFIRMATION_REQUIRED')],
      '/v1/account/confirmation': [CHALLENGE],
    });
    await askToDelete();
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    const quick = global.fetch;
    let answer = () => undefined as void;
    global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return quick(...args);
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar' }).at(-1)!);
    await act(async () => answer());
    expect(calls.map((c) => c.path)).toEqual([
      '/v1/account',
      '/v1/account/confirmation',
      '/v1/account/confirmation/verify',
    ]);
    expect(screen).toHavePathname('/privacidad/borrar');
  });

  test('si no hay por dónde mandar el código, lo dice y lleva a soporte (PRO9-04)', async () => {
    mockServer({
      '/v1/account': [serverFailure(403, 'CONFIRMATION_REQUIRED')],
      '/v1/account/confirmation': [serverFailure(409, 'CONFLICT')],
    });
    await askToDelete();
    expect(await screen.findByText(/tu cuenta no tiene correo/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hablar con soporte' }));
    await waitFor(() => expect(screen).toHavePathname('/ayuda'));
  });

  test('la copia de datos se entrega como archivo .json con las partes elegidas', async () => {
    const calls = mockServer({
      '/v1/privacy/export': [
        { generatedAt: '2026-12-21T18:00:00.000Z', sections: { account: {} } },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/privacidad/descargar' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Pedir mi archivo' }));
    expect(await screen.findByText('Tu archivo está listo.')).toBeTruthy();
    expect(calls[0]?.body).toEqual({ sections: expect.arrayContaining(['account']) });
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringMatching(/lumen-datos-2026-12-21\.json$/),
      expect.objectContaining({ mimeType: 'application/json' }),
    );
  });
});

describe('Cerrar sesión (AUD-53)', () => {
  beforeEach(signedIn);

  test('desde Ajustes cierra la sesión en el servidor y en el móvil', async () => {
    const session = {
      id: '0192f0c0-0000-7000-8000-000000000001',
      deviceName: 'iPhone',
      platform: 'ios',
      createdAt: '2026-12-01T10:00:00.000Z',
      lastSeenAt: '2026-12-23T10:00:00.000Z',
      current: true,
    };
    const calls = mockServer({
      '/v1/account/sessions': [[session]],
      [`/v1/account/sessions/${session.id}`]: [null],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    const confirm = await screen.findAllByRole('button', { name: 'Cerrar sesión' });
    await fireEvent.press(confirm.at(-1)!);
    await waitFor(() => expect(useSession.getState().status).toBe('signedOut'));
    expect(calls.map((c) => c.path)).toContain(`/v1/account/sessions/${session.id}`);
  });

  test('el nombre de usuario se cambia desde Ajustes sin tocar el visible (USO-17)', async () => {
    const days = serverFailure(429, 'RATE_LIMITED', { 'Retry-After': `${3 * 86_400}` });
    const calls = mockServer({
      '/v1/account/username-availability/marta.s': [{ available: true }],
      '/v1/account/username': [days, null],
      '/v1/account': [{ ...TEST_ACCOUNT, username: 'marta.s' }],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await fireEvent.press(await screen.findByText('Nombre de usuario'));
    await waitFor(() => expect(screen).toHavePathname('/ajustes/usuario'));
    const save = () => screen.getByRole('button', { name: 'Guardar' });
    await fireEvent.changeText(screen.getByLabelText('Nombre de usuario'), '');
    await fireEvent.press(save());
    expect(calls.map((c) => c.path)).not.toContain('/v1/account/username');
    await fireEvent.changeText(screen.getByLabelText('Nombre de usuario'), '@Marta.S');
    expect(await screen.findByText(/Disponible/)).toBeTruthy();
    await fireEvent.press(save());
    expect(await screen.findByText(/dentro de 3 días/)).toBeTruthy();
    await fireEvent.press(save());
    await waitFor(() => expect(useSession.getState().account?.username).toBe('marta.s'));
    expect(calls.filter((c) => c.path === '/v1/account/username').at(-1)?.body).toEqual({
      username: 'marta.s',
    });
  });

  test('si para cambiarlo hay que confirmar quién eres, pide el código y lo repite', async () => {
    const calls = mockServer({
      '/v1/account/username-availability/marta.s': [{ available: true }],
      '/v1/account/username': [serverFailure(403, 'CONFIRMATION_REQUIRED'), null],
      '/v1/account/confirmation': [
        {
          challengeId: 'c'.repeat(32),
          channel: 'email',
          expiresAt: '2026-12-25T20:00:00Z',
          resendAfterSeconds: 45,
        },
      ],
      '/v1/account': [{ ...TEST_ACCOUNT, username: 'marta.s' }],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/usuario' });
    await fireEvent.changeText(screen.getByLabelText('Nombre de usuario'), 'marta.s');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(useSession.getState().account?.username).toBe('marta.s'));
    expect(calls.filter((c) => c.path === '/v1/account/username')).toHaveLength(2);
  });
});
