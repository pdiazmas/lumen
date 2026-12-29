import * as Notifications from 'expo-notifications';
import { renderRouter, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

const permission = jest.mocked(Notifications.getPermissionsAsync);
const address = jest.mocked(Notifications.getDevicePushTokenAsync);
const DATA = 'AB'.repeat(32);

describe('avisos con la app cerrada (NUC-16)', () => {
  beforeEach(signedIn);
  const told = (calls: { path: string; body?: unknown }[]) =>
    calls.filter(({ path }) => path === '/v1/push-token');

  test('con permiso, dice al servidor a qué iPhone avisar', async () => {
    address.mockResolvedValueOnce({ type: 'ios', data: DATA });
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(told(calls)).toHaveLength(1));
    expect(told(calls)[0]).toMatchObject({ body: { token: DATA.toLowerCase(), language: 'es' } });
  });

  test('sin permiso no pide nada', async () => {
    address.mockClear();
    permission.mockResolvedValue({ granted: false } as never);
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await waitFor(() => expect(permission).toHaveBeenCalled());
    expect(address).not.toHaveBeenCalled();
    expect(told(calls)).toEqual([]);
  });
});
