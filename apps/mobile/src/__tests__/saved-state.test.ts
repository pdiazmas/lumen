import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { scheduleComeBack } from '@/shell/comeBack';
import {
  changeNotificationPrefs,
  useLoadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { restorePreferences, usePreferences } from '@/state/preferences';
import { useSession } from '@/state/session';
import { accountStorage, notificationPrefsStorage, tokenStorage } from '@/state/tokenStorage';
import { act, renderHook, waitFor } from '@/testing/render';
import { mockServer, signedIn, TEST_ACCOUNT, TEST_TOKENS } from '@/testing/router';

const session = () => useSession.getState();
beforeEach(signedIn);
afterEach(() => jest.restoreAllMocks());

test('si el llavero falla al salir, se sale igual', async () => {
  jest.spyOn(tokenStorage, 'clear').mockRejectedValue(new Error('llavero'));
  await session().signOut();
  expect(session()).toMatchObject({ status: 'signedOut', tokens: null, account: null });
});

test('un cambio en la cuenta también vale al abrir sin conexión', async () => {
  await session().signIn(TEST_TOKENS, TEST_ACCOUNT);
  session().setAccount({ ...TEST_ACCOUNT, username: 'marta.nueva' });
  await waitFor(async () =>
    expect(await accountStorage.load()).toMatchObject({ username: 'marta.nueva' }),
  );
});

test('los recordatorios apagados siguen apagados al volver a abrir la app', async () => {
  const before = usePreferences.getState();
  await restorePreferences();
  before.setComeBack(false);
  await waitFor(async () => {
    const saved = await require('expo-secure-store').getItemAsync('lumen.preferences');
    expect(JSON.parse(saved)).toMatchObject({ comeBack: false });
  });
  before.setComeBack(true);
});

test('un cambio en los avisos queda en el móvil, y tras un rato fuera se vuelven a pedir', async () => {
  const PATH = '/v1/notification-preferences';
  const calls = mockServer({});
  useNotificationPrefs.setState({ prefs: NOTIFICATION_DEFAULTS, fresh: true });
  await changeNotificationPrefs((prefs) => ({ ...prefs, quietHours: true }));
  expect(await notificationPrefsStorage.load()).toMatchObject({ quietHours: true });

  const reads = () => calls.filter(({ path, body }) => path === PATH && !body).length;
  AppState.currentState = 'active';
  const listen = jest.spyOn(AppState, 'addEventListener');
  const now = jest.spyOn(Date, 'now');
  const { unmount } = await renderHook(() => useLoadNotificationPrefs());
  const goes = (state: 'background' | 'active') =>
    act(async () => listen.mock.calls.forEach(([event, run]) => event === 'change' && run(state)));
  expect(reads()).toBe(0);
  await goes('background');
  now.mockReturnValue(Date.now() + 61_000);
  await goes('active');
  expect(reads()).toBe(1);
  await unmount();
});

test('si el sistema falla una vez al programar, la siguiente sí programa', async () => {
  const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
  schedule.mockClear();
  schedule.mockRejectedValueOnce(new Error('sistema'));
  await expect(scheduleComeBack(['uno'], true)).rejects.toThrow('sistema');
  schedule.mockClear();
  await scheduleComeBack(['uno'], true);
  expect(schedule).toHaveBeenCalledTimes(1);
});
