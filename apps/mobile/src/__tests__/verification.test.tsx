import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { verificationExit } from '@/features/kyc/exit';
import { useSession } from '@/state/session';

const SESSION_ID = 'sesion-kyc-0123456789';

describe('Verificación de identidad (NUC-05, NUC-06)', () => {
  beforeEach(signedIn);

  test('recorre documento y selfie, y muestra la insignia al aprobarse', async () => {
    const verified = { ...TEST_ACCOUNT, verified: true, verification: 'approved' };
    const calls = mockServer({
      '/v1/identity-verification': [{ sessionId: SESSION_ID }],
      [`/v1/identity-verification/${SESSION_ID}/complete`]: [{ verification: 'approved' }],
      '/v1/account': [verified],
    });
    await renderRouter(routes(), { initialUrl: '/verificacion' });
    expect(screen.getByText('Qué hacemos con tus datos')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Empezar' }));

    expect(await screen.findByText('Coloca el anverso del DNI dentro del marco')).toBeTruthy();
    expect(screen.getByLabelText('Paso 2 de 3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hacer la foto' }));
    expect(screen.getByText('Ahora el reverso del DNI')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hacer la foto' }));

    expect(await screen.findByText('Mira a la cámara y gira despacio la cabeza')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hacer la foto' }));

    expect(await screen.findByText('Identidad verificada')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeTruthy();
    expect(useSession.getState().account?.verified).toBe(true);
    expect(
      calls.map((c) => c.path).filter((path) => path !== '/v1/notification-preferences'),
    ).toEqual([
      '/v1/identity-verification',
      `/v1/identity-verification/${SESSION_ID}/complete`,
      '/v1/account',
    ]);
  });

  test('un menor de edad no queda verificado', async () => {
    useSession.getState().setAccount({ ...TEST_ACCOUNT, verification: 'underage' });
    await renderRouter(routes(), { initialUrl: '/verificacion/estado' });
    expect(screen.getByText('Menor de 18 años')).toBeTruthy();
    expect(screen.getByText('LUMEN es solo para adultos.')).toBeTruthy();
  });

  test('si se rechaza, ofrece repetir', async () => {
    useSession.getState().setAccount({ ...TEST_ACCOUNT, verification: 'rejected' });
    await renderRouter(routes(), { initialUrl: '/verificacion/estado' });
    await fireEvent.press(screen.getByRole('button', { name: 'Repetir' }));
    await waitFor(() => expect(screen.getByText('Qué hacemos con tus datos')).toBeTruthy());
  });

  test('el resultado sale de la cuenta, no del enlace', async () => {
    await renderRouter(routes(), { initialUrl: '/verificacion/estado?verification=approved' });
    expect(screen.queryByText('Identidad verificada')).toBeNull();
    expect(await screen.findByText('Qué hacemos con tus datos')).toBeTruthy();
  });

  test('al terminar vuelve a la pantalla que la pidió, solo si es de la app', () => {
    expect(verificationExit('/citas')).toBe('/citas');
    expect(verificationExit(undefined)).toBe('/inicio');
    expect(verificationExit('https://ejemplo.com')).toBe('/inicio');
    expect(verificationExit('//ejemplo.com')).toBe('/inicio');
  });
});
