import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { useSession } from '@/state/session';
import {
  mockServer,
  routes,
  serverFailure,
  signedIn,
  signedOut,
  TEST_ACCOUNT,
} from '@/testing/router';
import { finishOnboarding } from '@/state/onboarding';

// Un alta a medias en una prueba no manda a la siguiente a terminarla.
afterEach(finishOnboarding);

const frozen = { ...TEST_ACCOUNT, status: 'frozen', frozenAt: '2026-12-20T10:02:00Z' };

describe('Bienvenida (NUC-15)', () => {
  beforeEach(signedIn);

  test('presenta los pilares de esta versión y sigue a los modos', async () => {
    compileWith('social,citas');
    await renderRouter(routes(), { initialUrl: '/pilares' });
    expect(screen.getByText('Tus pilares, una sola cuenta')).toBeTruthy();
    expect(screen.getByText('Solo personas verificadas')).toBeTruthy();
    expect(screen.queryByText('Pedidos y reservas de mesa')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen).toHavePathname('/modos');
  });
});

describe('Bloqueo de emergencia (NUC-25)', () => {
  beforeEach(signedIn);

  test('congelar lleva a la pantalla de cuenta congelada', async () => {
    const calls = mockServer({
      // Con qué reactivar después (SEG-06) se ha podido poner en otro dispositivo (APA8-03).
      '/v1/account': [{ ...TEST_ACCOUNT, secondFactor: true }, frozen, frozen],
      // La primera respuesta se perdió: ya estaba congelada (APA8-04).
      '/v1/account/freeze': [serverFailure(423, 'ACCOUNT_FROZEN')],
      '/v1/account/sessions': [[]],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/emergencia' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Congelar ahora' })).toBeEnabled(),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Congelar ahora' }));
    // Se confirma en la hoja: congelar cierra todas las sesiones.
    expect(screen.getByText('¿Congelar tu cuenta?')).toBeTruthy();
    // La hoja va dentro del cuerpo, antes del pie: su botón es el primero.
    const [confirm] = screen.getAllByRole('button', { name: 'Congelar ahora' });
    await fireEvent.press(confirm!);
    expect(await screen.findByText('Tu cuenta está congelada')).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain('/v1/account/freeze');
  });

  test('sin passkey ni contraseña no se puede congelar: no habría vuelta (SEG-06)', async () => {
    mockServer({ '/v1/account': [TEST_ACCOUNT] });
    await renderRouter(routes(), { initialUrl: '/seguridad/emergencia' });
    expect(screen.getByRole('button', { name: 'Congelar ahora' })).toBeDisabled();
  });

  test('con la cuenta congelada no se puede volver a los pilares', async () => {
    useSession.setState({ account: frozen as never });
    mockServer({ '/v1/account': [frozen], '/v1/account/sessions': [[]] });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(screen).toHavePathname('/congelada'));
  });
});

describe('Notificaciones (NUC-16)', () => {
  beforeEach(signedIn);

  test('cada interruptor se guarda al momento', async () => {
    const calls = mockServer({
      '/v1/notification-preferences': [
        NOTIFICATION_DEFAULTS,
        NOTIFICATION_DEFAULTS,
        NOTIFICATION_DEFAULTS,
      ],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/notificaciones' });
    await fireEvent.press(
      await screen.findByRole('switch', { name: 'No molestar de 23:00 a 8:00' }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/v1/notification-preferences',
        body: { ...NOTIFICATION_DEFAULTS, quietHours: true },
      }),
    );
  });
});

describe('Bloqueados (NUC-19)', () => {
  beforeEach(signedIn);

  test('lista a quien bloqueaste y permite desbloquear', async () => {
    const adrian = {
      accountId: '01900000-0000-7000-8000-0000000000aa',
      username: 'adrianr',
      displayName: 'Adrián R.',
      blockedAt: '2026-12-03T10:00:00Z',
    };
    const calls = mockServer({ '/v1/blocks': [{ blocked: [adrian] }, { blocked: [] }] });
    await renderRouter(routes(), { initialUrl: '/privacidad/bloqueados' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Desbloquear' }));
    expect(await screen.findByText('No has bloqueado a nadie')).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain(`/v1/blocks/${adrian.accountId}`);
  });
});

describe('Recuperar la cuenta (NUC-14)', () => {
  beforeEach(signedOut);

  test('el @usuario vale con arroba y, si no puede ser, dice por qué', async () => {
    await signedOut();
    const calls = mockServer({
      '/v1/recovery': [{ recoveryId: 'r'.repeat(32), sessionId: 'fake_sesion_123456' }],
    });
    await renderRouter(routes(), { initialUrl: '/recuperar/identidad' });
    const field = () => screen.getByLabelText('Tu nombre de usuario');
    await fireEvent.changeText(field(), 'begoña');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.getByText(/letras sin tilde ni ñ/)).toBeTruthy();
    await fireEvent.changeText(field(), ' @MartaSoler ');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    expect(calls.at(-1)!.body).toEqual({ username: 'martasoler' });
    // Atrás vuelve foto a foto y, desde la primera, al nombre tal como estaba.
    await fireEvent.press(screen.getByRole('button', { name: 'Atrás' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Atrás' }));
    expect(field().props.value).toBe(' @MartaSoler ');
  });

  test('en la versión de prueba dice que está cerrada y a quién escribir', async () => {
    mockServer({ '/v1/recovery': [serverFailure(409, 'RECOVERY_CLOSED')] });
    await renderRouter(routes(), { initialUrl: '/recuperar/identidad' });
    await fireEvent.changeText(screen.getByLabelText('Tu nombre de usuario'), 'martasoler');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText(/Escribe a soporte/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hacer la foto' })).toBeNull();
  });

  test('«No puedo entrar» lleva a la recuperación con verificación de identidad', async () => {
    const calls = mockServer({
      '/v1/recovery': [{ recoveryId: 'r'.repeat(43), sessionId: 'fake_sesion_123456' }],
      '/v1/recovery/verify': [{ status: 'waiting', readyAt: '2026-12-21T10:00:00Z' }],
      '/v1/recovery/status': [{ status: 'waiting', readyAt: '2026-12-21T10:00:00Z' }],
    });
    await renderRouter(routes(), { initialUrl: '/entrar' });
    await fireEvent.press(screen.getByRole('button', { name: 'No puedo entrar' }));
    await fireEvent.press(screen.getByRole('button', { name: /Verificar mi identidad/ }));
    await fireEvent.changeText(screen.getByLabelText('Tu nombre de usuario'), 'MartaSoler');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    for (let i = 0; i < 3; i++)
      await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    expect(await screen.findByText(/Podrás entrar a partir del/)).toBeTruthy();
    expect(calls[0]).toEqual({ path: '/v1/recovery', body: { username: 'martasoler' } });
  });
});
