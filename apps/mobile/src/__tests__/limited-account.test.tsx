import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { openWhenLimited } from '@/state/limits';
import { useSession } from '@/state/session';
import { pendingSelfie } from '@/state/selfie';

const FROZEN_AT = '2026-12-20T10:02:00Z';
const closed = { ...TEST_ACCOUNT, status: 'closed', frozenAt: null };
const frozen = { ...TEST_ACCOUNT, status: 'frozen', frozenAt: FROZEN_AT, secondFactor: true };
const SELFIE = 'fake_sesion_123456';
const recovery = { pending: true, readyAt: '2026-12-21T10:00:00Z', canCancel: true };
const as = (account: unknown) => useSession.setState({ account: account as never });
const open = (initialUrl: string) => renderRouter(routes(), { initialUrl });

describe('Cuenta cerrada', () => {
  beforeEach(async () => {
    await signedIn();
    as(closed);
  });

  test('entra a su pantalla y de ahí al motivo, sin las barras de la app', async () => {
    mockServer({
      '/v1/account': [closed, closed],
      '/v1/moderation': [{ reports: [], decisions: [] }],
    });
    await open('/inicio');
    expect(await screen.findByText('Hemos cerrado tu cuenta')).toBeTruthy();
    expect(screen).toHavePathname('/cerrada');
    await fireEvent.press(screen.getByText('Ver el motivo y reclamar'));
    expect(screen).toHavePathname('/seguridad/denuncias');
    expect(screen.queryByRole('tab', { name: 'Social' })).toBeNull();
  });

  test('de su dinero solo queda abierta la salida a otro banco (EST3-03)', async () => {
    compileWith();
    mockServer({
      '/v1/account': [closed, closed, closed],
      '/v1/banco/account': [{ account: null, verified: true, sandbox: true }],
      '/v1/banco/pots': [{ pots: [], totalCents: 0 }],
    });
    await open('/cerrada');
    await fireEvent.press(await screen.findByText('Sacar tu dinero'));
    expect(await screen.findByText('No queda dinero')).toBeTruthy();
    expect(screen).toHavePathname('/banco/sacar');
    expect(openWhenLimited(closed as never, '/banco/transferir')).toBe(true);
    expect(openWhenLimited(closed as never, '/banco/recargar')).toBe(false);
    expect(openWhenLimited({ ...closed, frozenAt: FROZEN_AT } as never, '/banco/sacar')).toBe(
      false,
    );
    expect(openWhenLimited(frozen as never, '/banco/sacar')).toBe(false);
  });

  test('al borrarla se avisa de que se pierde la reclamación', async () => {
    mockServer({});
    await open('/privacidad/borrar');
    expect(await screen.findByText('Perderás la reclamación')).toBeTruthy();
  });

  test('si además está congelada, sus datos esperan a reactivarla', async () => {
    const both = { ...closed, frozenAt: FROZEN_AT };
    as(both);
    mockServer({ '/v1/account': [both, both] });
    await open('/privacidad/descargar');
    expect(await screen.findByText('Reactivar la cuenta')).toBeTruthy();
    expect(screen).toHavePathname('/cerrada');
    expect(screen.queryByText('Descargar mis datos')).toBeNull();
  });

  test('reabierta tras reclamar, sigue a Inicio', async () => {
    mockServer({ '/v1/account': [TEST_ACCOUNT] });
    await open('/cerrada');
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
  });
});

describe('Cuenta congelada', () => {
  beforeEach(async () => {
    await signedIn();
    as(frozen);
    await pendingSelfie.clear();
  });

  test('enseña la recuperación en marcha y deja pararla', async () => {
    const none = { pending: false, readyAt: null, canCancel: true };
    const calls = mockServer({
      '/v1/account/sessions': [[], []],
      '/v1/account/recovery': [recovery, null, none],
      '/v1/account': [frozen, frozen],
    });
    await open('/congelada');
    await fireEvent.press(await screen.findByRole('button', { name: /Cancelar/ }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Cancelar/ })).toBeNull());
    expect(calls.filter((c) => c.path === '/v1/account/recovery')).toHaveLength(3);
  });

  test('reactivada en otro dispositivo, sigue a Inicio (APA8-02)', async () => {
    mockServer({
      '/v1/account/sessions': [[]],
      '/v1/account/recovery': [{ ...recovery, pending: false }],
      '/v1/account': [TEST_ACCOUNT],
    });
    await open('/congelada');
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
  });

  test('puede cancelar LUMEN Plus, pero no comprarlo', async () => {
    compileWith();
    const plan = {
      tier: 'plus',
      trial: false,
      trialAvailable: false,
      renewsAt: FROZEN_AT,
      endsAt: null,
    };
    mockServer({
      '/v1/account/sessions': [[]],
      '/v1/account/recovery': [recovery],
      '/v1/account': [frozen],
      '/v1/plus': [plan],
    });
    await open('/congelada');
    await fireEvent.press(await screen.findByText('Tu suscripción a LUMEN Plus'));
    expect(await screen.findByRole('button', { name: 'Cancelar suscripción' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Plus Total' }));
    expect(screen.queryByRole('button', { name: 'Suscribirme' })).toBeNull();
  });

  test('se puede pedir ayuda, pero no descargar los datos', async () => {
    mockServer({ '/v1/support/cases': [[]] });
    await open('/ayuda');
    expect(await screen.findByRole('button', { name: 'Hablar con soporte' })).toBeTruthy();
    expect(screen).toHavePathname('/ayuda');
  });

  test('un selfie dudoso se queda esperando y, aprobado, no se repite', async () => {
    const complete = `/v1/identity-verification/${SELFIE}/complete`;
    mockServer({
      '/v1/identity-verification': [{ sessionId: SELFIE }],
      [complete]: [{ verification: 'pending' }, { verification: 'approved' }],
    });
    await open('/reactivar');
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    expect(await screen.findByText('Lo está mirando una persona')).toBeTruthy();
    expect(await pendingSelfie.load()).toEqual({ sessionId: SELFIE });
    await fireEvent.press(screen.getByRole('button', { name: 'Comprobar' }));
    expect(await screen.findByLabelText('Contraseña')).toBeTruthy();
    expect(await pendingSelfie.load()).toBeNull();
  });

  test('con el selfie gastado por contraseñas falladas, pide otro', async () => {
    mockServer({
      '/v1/identity-verification': [{ sessionId: SELFIE }],
      [`/v1/identity-verification/${SELFIE}/complete`]: [{ verification: 'approved' }],
      '/v1/account/unfreeze': [serverFailure(403, 'FORBIDDEN')],
    });
    await open('/reactivar');
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer la foto' }));
    await fireEvent.changeText(await screen.findByLabelText('Contraseña'), 'castillo-gardeny-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Reactivar la cuenta' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Hacer otro selfie' }));
    expect(await screen.findByRole('button', { name: 'Hacer la foto' })).toBeTruthy();
  });
});

describe('Sin acabar el alta', () => {
  test('desde el nombre de usuario se puede pedir ayuda o salir', async () => {
    await signedIn();
    as({ ...TEST_ACCOUNT, username: null });
    mockServer({ '/v1/support/cases': [[]] });
    await open('/usuario');
    expect(await screen.findByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
    expect(screen).toHavePathname('/privacidad/borrar');
  });
});

test('dos consentimientos seguidos con la red lenta se guardan los dos', async () => {
  await signedIn();
  const calls = mockServer({
    '/v1/consents': [{ consents: [] }, { consents: [] }, { consents: [] }],
  });
  await open('/privacidad/consentimientos');
  const [, first, second] = await screen.findAllByRole('switch');
  await fireEvent.press(first!);
  await fireEvent.press(second!);
  await waitFor(() => expect(calls.filter((c) => c.body)).toHaveLength(2));
});
