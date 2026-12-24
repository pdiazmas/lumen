import type { NotificationPrefs } from '@lumen/contracts';
import { changeNotificationPrefs, useNotificationPrefs } from '@/state/notificationPrefs';
import { mockServer, serverFailure, signedIn } from '@/testing/router';

const PATH = '/v1/notification-preferences';
const prefs = { quietHours: false, lockScreenContent: false, topics: {} } as NotificationPrefs;
const now = () => useNotificationPrefs.getState().prefs;

beforeEach(() => {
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

test('si no se guarda, vuelve lo que tiene el servidor y se avisa', async () => {
  const saved = { ...prefs, lockScreenContent: true };
  mockServer({ [PATH]: [serverFailure(500, 'INTERNAL'), saved] });
  await expect(changeNotificationPrefs((p) => ({ ...p, quietHours: true }))).rejects.toMatchObject({
    code: 'INTERNAL',
  });
  expect(now()?.quietHours).toBe(false);
});
