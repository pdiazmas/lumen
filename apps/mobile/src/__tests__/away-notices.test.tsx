import * as Notifications from 'expo-notifications';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';
import { stopAwayNotices } from '@/shell/awayNotices';
import { noticeCollector } from '../../modules/lumen-notices';

const permission = jest.mocked(Notifications.getPermissionsAsync);
const address = jest.mocked(Notifications.getDevicePushTokenAsync);
const DATA = 'AB'.repeat(32);
const KEY = 'k'.repeat(43);

/** El módulo del iPhone, con lo único que guarda. */
function iphone() {
  let owner: string | null = null;
  const collector = {
    owner: () => owner,
    checkedAt: () => (owner ? Date.now() - 5 * 60_000 : null),
    open: jest.fn((_url: string, _key: string, next: string) => void (owner = next)),
    close: jest.fn(() => void (owner = null)),
  };
  jest.mocked(noticeCollector).mockReturnValue(collector);
  return collector;
}

describe('avisos con la app cerrada (NUC-16)', () => {
  beforeEach(() => {
    stopAwayNotices();
    jest.mocked(noticeCollector).mockReturnValue(null);
    permission.mockResolvedValue({ granted: true } as never);
    address.mockClear();
    return signedIn();
  });
  const sent = (calls: { path: string; body?: unknown }[], path: string) =>
    calls.filter((call) => call.path === path);

  test('con permiso, dice al servidor a qué iPhone avisar', async () => {
    address.mockResolvedValueOnce({ type: 'ios', data: DATA });
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(sent(calls, '/v1/push-token')).toHaveLength(1));
    expect(sent(calls, '/v1/push-token')[0]).toMatchObject({
      body: { token: DATA.toLowerCase(), language: 'es' },
    });
  });

  test('sin permiso no pide nada', async () => {
    permission.mockResolvedValue({ granted: false } as never);
    const collector = iphone();
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(permission).toHaveBeenCalled());
    expect(address).not.toHaveBeenCalled();
    expect(sent(calls, '/v1/push-token')).toEqual([]);
    expect(collector.open).not.toHaveBeenCalled();
  });

  test('sin dirección de Apple, el iPhone abre su buzón una vez y al salir lo cierra', async () => {
    const collector = iphone();
    const calls = mockServer({ '/v1/notice-mailbox': [{ key: KEY }] });
    await renderRouter(routes(), { initialUrl: '/ajustes/notificaciones' });
    await waitFor(() => expect(collector.open).toHaveBeenCalled());
    expect(await screen.findByText(/Última vez que miró: hace 5 min/)).toBeOnTheScreen();
    expect(sent(calls, '/v1/notice-mailbox')).toHaveLength(1);
    expect(collector.open.mock.calls[0]).toEqual([
      expect.stringMatching(/\/v1\/notice-mailbox$/),
      KEY,
      expect.stringMatching(/:es$/),
    ]);
    stopAwayNotices();
    expect(collector.owner()).toBeNull();
  });

  test('el permiso se pide desde los ajustes de la app', async () => {
    permission.mockResolvedValue({ granted: false, canAskAgain: true } as never);
    const ask = jest.mocked(Notifications.requestPermissionsAsync);
    ask.mockClear();
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/ajustes/notificaciones' });
    await screen.findByText('LUMEN no puede avisarte con la app cerrada.');
    await fireEvent.press(screen.getByRole('switch', { name: 'Notificaciones' }));
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
