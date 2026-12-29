import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import { Linking } from 'react-native';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

const LINK = '/v1/push-link';
const URL = '/ajustes/notificaciones';

describe('avisos con la app cerrada, por la web (NUC-16, D-287)', () => {
  beforeEach(signedIn);

  test('abre la página con el código ya puesto (D-292)', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockServer({
      [LINK]: [
        { available: true, linked: false },
        { code: 'ABCD2345', expiresAt: '2026-12-29T12:00:00.000Z' },
      ],
    });
    await renderRouter(routes(), { initialUrl: URL });
    await fireEvent.press(await screen.findByRole('button', { name: 'Activar' }));
    expect(await screen.findByText('ABCD2345')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir la página' }));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/avisos\/#codigo=ABCD2345$/));
    open.mockRestore();
  });

  test('si ya llegan, se pueden quitar', async () => {
    mockServer({
      [LINK]: [{ available: true, linked: true }, null, { available: true, linked: false }],
    });
    await renderRouter(routes(), { initialUrl: URL });
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar' }));
    expect(await screen.findByRole('button', { name: 'Activar' })).toBeTruthy();
  });

  test('si el servidor no los ofrece, no se enseñan', async () => {
    const calls = mockServer({
      [LINK]: [{ available: false, linked: false }],
      '/v1/notification-preferences': [NOTIFICATION_DEFAULTS],
    });
    await renderRouter(routes(), { initialUrl: URL });
    await waitFor(() => expect(calls.some(({ path }) => path === LINK)).toBe(true));
    expect(await screen.findByText('Mensajes')).toBeTruthy();
    expect(screen.queryByText('Con la app cerrada')).toBeNull();
  });
});
