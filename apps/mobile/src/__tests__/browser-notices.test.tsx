import { Platform } from 'react-native';
import { BrowserNotices } from '@/features/notifications/BrowserNotices';
import { browserNoticesOn, onBrowserNotice, turnOffBrowserNotices } from '@/shell/browserNotices';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { mockServer, signedIn } from '@/testing/router';

const SUBSCRIPTION = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
};

/** Lo que pone el navegador: el permiso, el trabajador y su suscripción. */
function browser(answer: 'granted' | 'denied') {
  let current: object | null = null;
  const made = {
    toJSON: () => ({ ...SUBSCRIPTION, expirationTime: null }),
    unsubscribe: jest.fn(async () => {
      current = null;
      return true;
    }),
  };
  const pushManager = {
    getSubscription: async () => current,
    subscribe: jest.fn(async () => (current = made)),
  };
  const registration = { pushManager };
  const heard = new Set<(event: { data: unknown }) => void>();
  const serviceWorker = {
    register: jest.fn(async () => registration),
    getRegistration: async () => registration,
    ready: Promise.resolve(registration),
    addEventListener: (_: string, hear: never) => heard.add(hear),
    removeEventListener: (_: string, hear: never) => heard.delete(hear),
  };
  const requestPermission = jest.fn(async () => answer);
  Object.assign(navigator, { serviceWorker });
  Object.assign(globalThis, {
    PushManager: class {},
    Notification: { permission: 'default', requestPermission },
  });
  const say = (data: unknown) => heard.forEach((hear) => hear({ data }));
  return { made, pushManager, requestPermission, serviceWorker, say };
}

const toggle = () => screen.findByRole('switch', { name: 'Notificaciones' });

describe('avisos del navegador (NUC-16, D-294)', () => {
  const os = Platform.OS;
  beforeEach(async () => {
    Platform.OS = 'web' as never;
    await signedIn();
  });
  afterEach(async () => {
    await turnOffBrowserNotices().catch(() => undefined);
    Platform.OS = os;
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    delete (globalThis as { PushManager?: unknown }).PushManager;
    delete (globalThis as { Notification?: unknown }).Notification;
  });

  test('al encenderlos pide el permiso y apunta este navegador; al apagarlos, lo quita', async () => {
    const { made, pushManager, requestPermission } = browser('granted');
    const calls = mockServer({ '/v1/push-key': [{ key: 'llave' }] });
    await render(<BrowserNotices />);
    expect(requestPermission).not.toHaveBeenCalled();
    await fireEvent.press(await toggle());
    expect(await screen.findByText(/^Te avisamos aunque la pestaña esté cerrada/)).toBeTruthy();
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: 'llave',
    });
    expect(calls.at(-1)).toEqual({
      path: '/v1/push-subscription',
      body: { subscription: SUBSCRIPTION, language: 'es' },
    });
    expect(browserNoticesOn()).toBe(true);
    await fireEvent.press(await toggle());
    await waitFor(() => expect(made.unsubscribe).toHaveBeenCalled());
    expect(browserNoticesOn()).toBe(false);
  });

  test('si el navegador no los permite, se dice', async () => {
    const { pushManager } = browser('denied');
    mockServer({});
    await render(<BrowserNotices />);
    await fireEvent.press(await toggle());
    expect(await screen.findByText(/^El navegador no permite/)).toBeTruthy();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  test('un navegador que no los tiene lo dice y no se puede tocar', async () => {
    mockServer({});
    await render(<BrowserNotices />);
    expect(await screen.findByText('Este navegador no admite avisos.')).toBeTruthy();
    expect(await toggle()).toBeDisabled();
  });

  test('un aviso tocado con la web abierta solo lleva a pantallas de LUMEN', () => {
    const { say } = browser('granted');
    const open = jest.fn();
    const stop = onBrowserNotice(open);
    say({ href: 'https://malo.test' });
    say(null);
    say({ href: '/mensajes' });
    stop();
    say({ href: '/mensajes' });
    expect(open.mock.calls).toEqual([[{ href: '/mensajes' }]]);
  });
});
