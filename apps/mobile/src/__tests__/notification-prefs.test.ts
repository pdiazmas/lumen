import { NOTIFICATION_DEFAULTS as prefs } from '@lumen/contracts';
import { AppState } from 'react-native';
import {
  changeNotificationPrefs,
  loadNotificationPrefs,
  useLoadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { useSession } from '@/state/session';
import { notificationPrefsStorage } from '@/state/tokenStorage';
import { renderHook, waitFor } from '@/testing/render';
import { mockServer, noAnswer, serverFailure, signedIn } from '@/testing/router';

const PATH = '/v1/notification-preferences';
const now = () => useNotificationPrefs.getState().prefs;

beforeEach(async () => {
  signedIn();
  await useSession.getState().signOut();
  signedIn();
  useNotificationPrefs.setState({ prefs });
});

test('dos interruptores tocados seguidos no se pisan: lo último que se guarda los lleva a los dos', async () => {
  const calls = mockServer({});
  await Promise.all([
    changeNotificationPrefs((p) => ({ ...p, quietHours: true })),
    changeNotificationPrefs((p) => ({ ...p, lockScreenContent: true })),
  ]);
  const both = { quietHours: true, lockScreenContent: true };
  expect(calls.at(-1)).toMatchObject({ path: PATH, body: both });
  expect(now()).toMatchObject(both);
});

test('si no se guarda, vuelve lo último que confirmó el servidor y se avisa', async () => {
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL'), prefs] });
  await expect(changeNotificationPrefs((p) => ({ ...p, quietHours: true }))).rejects.toMatchObject({
    code: 'INTERNAL',
  });
  expect(now()?.quietHours).toBe(false);
});

test('si se pierde la respuesta pero se guardó, se queda como está y no se da por fallido (R6-02)', async () => {
  mockServer({ [PATH]: [noAnswer(), { ...prefs, quietHours: true }] });
  await changeNotificationPrefs((p) => ({ ...p, quietHours: true }));
  expect(now()?.quietHours).toBe(true);
});

test('si falla el primero de dos cambios y el segundo se guarda, se ven los dos como quedaron', async () => {
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL'), prefs] });
  const [first] = await Promise.allSettled([
    changeNotificationPrefs((p) => ({ ...p, quietHours: true })),
    changeNotificationPrefs((p) => ({ ...p, lockScreenContent: true })),
  ]);
  expect(first.status).toBe('rejected');
  expect(now()).toMatchObject({ quietHours: true, lockScreenContent: true });
});

test('una lectura que llega después de tocar un interruptor no lo deshace', async () => {
  mockServer({ [PATH]: [prefs] });
  const slow = loadNotificationPrefs();
  await Promise.all([slow, changeNotificationPrefs((p) => ({ ...p, quietHours: true }))]);
  expect(now()?.quietHours).toBe(true);
});

test('un guardado que falla tras cerrar sesión no deja las preferencias a la cuenta siguiente', async () => {
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL'), prefs] });
  const saving = changeNotificationPrefs((p) => ({ ...p, quietHours: true })).catch(
    () => undefined,
  );
  await useSession.getState().signOut();
  await saving;
  expect(now()).toBeNull();
});

test('sin conexión al abrir valen las últimas guardadas, y se insiste hasta tener las del servidor (S3-05)', async () => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  useNotificationPrefs.setState({ prefs: null, fresh: false });
  await notificationPrefsStorage.save({ ...prefs, quietHours: true });
  const calls = mockServer({
    [PATH]: [serverFailure(503, 'UNAVAILABLE'), serverFailure(503, 'UNAVAILABLE'), prefs],
  });
  const { unmount } = await renderHook(() => useLoadNotificationPrefs());
  await waitFor(() => expect(now()?.quietHours).toBe(true));
  await jest.advanceTimersByTimeAsync(20_000);
  expect(useNotificationPrefs.getState()).toEqual({ prefs, fresh: true });
  const asked = calls.length;
  await jest.advanceTimersByTimeAsync(60_000);
  expect(calls).toHaveLength(asked);
  await unmount();
  jest.useRealTimers();
});

test('al cerrar sesión no queda en el móvil ninguna preferencia', async () => {
  mockServer({ [PATH]: [prefs] });
  await loadNotificationPrefs();
  expect(await notificationPrefsStorage.load()).toEqual(prefs);
  await useSession.getState().signOut();
  expect(await notificationPrefsStorage.load()).toBeNull();
});
