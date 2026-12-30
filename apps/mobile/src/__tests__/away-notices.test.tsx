import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { startAwayNotices, stopAwayNotices } from '@/shell/awayNotices';
import { usePreferences } from '@/state/preferences';
import { noticeCollector } from '../../modules/lumen-notices';

/** Lo que se sabe de cómo se compiló la app: aquí, solo si lleva el proyecto de Firebase. */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }));

const permission = jest.mocked(Notifications.getPermissionsAsync);
const address = jest.mocked(Notifications.getDevicePushTokenAsync);
const DATA = 'AB'.repeat(32);
const KEY = 'k'.repeat(43);
const PREVIEW_KEY = `${'p'.repeat(43)}=`;

/** El módulo del iPhone, con lo único que guarda. */
function iphone({ preview = false } = {}) {
  let owner: string | null = null;
  const collector = {
    owner: () => owner,
    checkedAt: () => (owner ? Date.now() - 5 * 60_000 : null),
    open: jest.fn((_url: string, _key: string, next: string) => void (owner = next)),
    close: jest.fn(() => void (owner = null)),
    canPreview: () => preview,
    previewKey: () => PREVIEW_KEY,
    keepVault: jest.fn(async () => undefined),
    dropVault: jest.fn(),
  };
  jest.mocked(noticeCollector).mockReturnValue(collector);
  return collector;
}

describe('avisos con la app cerrada (NUC-16)', () => {
  beforeEach(() => {
    stopAwayNotices();
    jest.mocked(noticeCollector).mockReturnValue(null);
    permission.mockResolvedValue({ granted: true } as never);
    address.mockReset().mockRejectedValue(new Error('aps-environment'));
    return signedIn();
  });
  const sent = (calls: { path: string; body?: unknown }[], path: string) =>
    calls.filter((call) => call.path === path);
  /** La dirección que la app da al servidor al abrirse. */
  async function toldToServer() {
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(sent(calls, '/v1/push-token')).toHaveLength(1));
    return sent(calls, '/v1/push-token')[0]!.body;
  }

  test('con permiso, dice al servidor a qué iPhone avisar', async () => {
    address.mockResolvedValueOnce({ type: 'ios', data: DATA });
    expect(await toldToServer()).toMatchObject({ token: DATA.toLowerCase(), language: 'es' });
  });

  test('con la cuenta de Apple, da su clave para que el aviso diga quién escribe, y se puede apagar (D-299)', async () => {
    address.mockResolvedValue({ type: 'ios', data: DATA });
    const collector = iphone({ preview: true });
    const calls = mockServer({ '/v1/notification-preferences': [NOTIFICATION_DEFAULTS] });
    await renderRouter(routes(), { initialUrl: '/ajustes/notificaciones' });
    expect(await screen.findByText(/^Te avisamos al momento/)).toBeOnTheScreen();
    const last = () => sent(calls, '/v1/push-token').at(-1)?.body;
    await waitFor(() => expect(last()).toMatchObject({ previewKey: PREVIEW_KEY }));
    collector.dropVault.mockClear();
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Mostrar quién escribe y el mensaje' }),
    );
    await waitFor(() => expect(last()).not.toHaveProperty('previewKey'));
    expect(collector.dropVault).toHaveBeenCalled();
  });

  describe('en Android (D-301)', () => {
    const FCM = `${'d'.repeat(22)}:APA91b${'X'.repeat(130)}`;
    const compiledWith = (googleServicesFile?: string) =>
      void (Constants.expoConfig = { android: { googleServicesFile } } as never);
    beforeEach(() => void jest.replaceProperty(Platform, 'OS', 'android'));
    afterEach(() => jest.restoreAllMocks());

    test('con el proyecto de Firebase, crea el canal y da al servidor su dirección en Google', async () => {
      compiledWith('./google-services.json');
      address.mockResolvedValueOnce({ type: 'android', data: FCM });
      expect(await toldToServer()).toMatchObject({ token: FCM, via: 'google', language: 'es' });
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
        'avisos',
        expect.objectContaining({
          name: 'Avisos',
          importance: Notifications.AndroidImportance.HIGH,
        }),
      );
    });

    test('sin él no pide dirección ni ofrece avisos que no llegarían', async () => {
      compiledWith();
      usePreferences.getState().setOfferNotices(true);
      permission.mockResolvedValue({ granted: false, canAskAgain: true } as never);
      const calls = mockServer({});
      await renderRouter(routes(), { initialUrl: '/mensajes' });
      await waitFor(() => expect(permission).toHaveBeenCalled());
      expect(address).not.toHaveBeenCalled();
      expect(sent(calls, '/v1/push-token')).toHaveLength(0);
      expect(screen.queryByText('¿Te avisamos cuando te escriban?')).toBeNull();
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

  test('con dirección pero un servidor sin Apple, también abre su buzón', async () => {
    address.mockResolvedValue({ type: 'ios', data: DATA });
    const collector = iphone();
    mockServer({
      '/v1/push-token': [serverFailure(404, 'NOT_FOUND')],
      '/v1/notice-mailbox': [{ key: KEY }],
    });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(collector.open).toHaveBeenCalled());
  });

  test('si Apple no contesta, no se queda esperando', async () => {
    jest.useFakeTimers();
    address.mockReturnValue(new Promise(() => undefined));
    const collector = iphone();
    mockServer({ '/v1/notice-mailbox': [{ key: KEY }] });
    const started = startAwayNotices();
    await jest.advanceTimersByTimeAsync(10_000);
    await started;
    expect(collector.open).toHaveBeenCalled();
    jest.useRealTimers();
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

  test('sin permiso, Mensajes ofrece activarlos y descartarlo se recuerda', async () => {
    permission.mockResolvedValue({ granted: false, canAskAgain: true } as never);
    const ask = jest.mocked(Notifications.requestPermissionsAsync);
    ask.mockClear();
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Activar avisos' }));
    expect(ask).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Ahora no' }));
    expect(screen.queryByText('¿Te avisamos cuando te escriban?')).toBeNull();
    expect(usePreferences.getState().offerNotices).toBe(false);
  });

  test('con permiso, Mensajes no ofrece nada', async () => {
    usePreferences.getState().setOfferNotices(true);
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    await waitFor(() => expect(permission).toHaveBeenCalled());
    expect(screen.queryByText('¿Te avisamos cuando te escriban?')).toBeNull();
  });
});
