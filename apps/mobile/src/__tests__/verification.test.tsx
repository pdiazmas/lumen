import type { VerificationState } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { openAuthSessionAsync } from 'expo-web-browser';
import { verificationExit } from '@/features/kyc/exit';
import { useSession } from '@/state/session';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(async () => ({})) }));

const SESSION_ID = 'sesion-kyc-0123456789';

/** La cuenta en ese estado, también para quien la vuelve a pedir. */
function withState(verification: VerificationState) {
  const account = { ...TEST_ACCOUNT, verification };
  useSession.getState().setAccount(account);
  mockServer({ '/v1/account': [account, account] });
}

describe('Verificación de identidad (NUC-05, NUC-06)', () => {
  beforeEach(signedIn);

  test('recorre documento y selfie, y muestra la insignia al aprobarse', async () => {
    const verified = { ...TEST_ACCOUNT, verified: true, verification: 'approved' };
    const calls = mockServer({
      '/v1/identity-verification': [{ sessionId: SESSION_ID }],
      [`/v1/identity-verification/${SESSION_ID}/complete`]: [{ verification: 'approved' }],
      '/v1/account': [verified, verified],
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
      '/v1/account',
    ]);
  });

  test('con un proveedor real se hace en su página, sin cámara propia', async () => {
    const verified = { ...TEST_ACCOUNT, verified: true, verification: 'approved' };
    const url = 'https://verify.ejemplo/abc';
    mockServer({
      '/v1/identity-verification': [{ sessionId: SESSION_ID, url }],
      [`/v1/identity-verification/${SESSION_ID}/complete`]: [{ verification: 'approved' }],
      '/v1/account': [verified, verified],
    });
    await renderRouter(routes(), { initialUrl: '/verificacion' });
    await fireEvent.press(screen.getByRole('button', { name: 'Empezar' }));
    expect(await screen.findByText('Identidad verificada')).toBeTruthy();
    expect(openAuthSessionAsync).toHaveBeenCalledWith(url, 'lumen://verificacion');
  });

  test('un menor de edad no queda verificado', async () => {
    withState('underage');
    await renderRouter(routes(), { initialUrl: '/verificacion/estado' });
    expect(screen.getByText('Menor de 18 años')).toBeTruthy();
    expect(screen.getByText(/^LUMEN es solo para adultos/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ayuda y soporte' })).toBeTruthy();
  });

  test('en revisión no se vuelve a empezar: se enseña cómo está', async () => {
    withState('pending');
    await renderRouter(routes(), { initialUrl: '/verificacion' });
    await waitFor(() => expect(screen).toHavePathname('/verificacion/estado'));
  });

  test('si se rechaza, ofrece repetir', async () => {
    withState('rejected');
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
    expect(verificationExit('/comida/abrir')).toBe('/comida/abrir');
    expect(verificationExit('/banco?volver=1')).toBe('/banco?volver=1');
    expect(verificationExit('/banco/enviar')).toBe('/inicio');
    const id = '01900000-0000-7000-8000-000000000001';
    expect(verificationExit(`/trabajo/oferta/${id}`)).toMatchObject({ params: { id } });
    expect(verificationExit('/trabajo/oferta/../banco/enviar')).toBe('/inicio');
    expect(verificationExit(undefined)).toBe('/inicio');
    expect(verificationExit('https://ejemplo.com')).toBe('/inicio');
    expect(verificationExit('//ejemplo.com')).toBe('/inicio');
  });
});
