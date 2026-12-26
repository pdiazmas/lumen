import { NOTIFICATION_DEFAULTS as prefs } from '@lumen/contracts';
import {
  changeNotificationPrefs,
  loadNotificationPrefs,
  useNotificationPrefs,
} from '@/state/notificationPrefs';
import { useSession } from '@/state/session';
import { mockServer, serverFailure, signedIn } from '@/testing/router';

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
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL')] });
  await expect(changeNotificationPrefs((p) => ({ ...p, quietHours: true }))).rejects.toMatchObject({
    code: 'INTERNAL',
  });
  expect(now()?.quietHours).toBe(false);
});

test('si falla el primero de dos cambios y el segundo se guarda, se ven los dos como quedaron', async () => {
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL')] });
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
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL')] });
  const saving = changeNotificationPrefs((p) => ({ ...p, quietHours: true })).catch(
    () => undefined,
  );
  await useSession.getState().signOut();
  await saving;
  expect(now()).toBeNull();
});
