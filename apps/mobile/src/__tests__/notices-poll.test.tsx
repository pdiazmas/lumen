/** El sondeo de avisos con la app abierta (TRV-04). */
import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { centerApi } from '@/center/api';
import { useFreshNotices } from '@/center/fresh';
import { useNewNotices } from '@/center/useNewNotices';

const notices = jest.spyOn(centerApi, 'notices');
const reply = (unread: number) => ({ notices: [], unread, newest: null });
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  useFreshNotices.setState({ unread: 0 });
  notices.mockReset().mockResolvedValue(reply(0));
});
afterEach(() => jest.useRealTimers());

test('pregunta al abrir y cada 45 s, y deja de hacerlo al salir', async () => {
  const { unmount } = await renderHook(() => useNewNotices(() => undefined));
  expect(notices).toHaveBeenCalledTimes(1);
  await pass(90_000);
  expect(notices).toHaveBeenCalledTimes(3);
  await unmount();
  await pass(90_000);
  expect(notices).toHaveBeenCalledTimes(3);
});

test('una respuesta que llega tarde no pisa la siguiente ni la cuenta de quien ya ha salido', async () => {
  const slow = Promise.withResolvers<ReturnType<typeof reply>>();
  const last = Promise.withResolvers<ReturnType<typeof reply>>();
  notices.mockReturnValueOnce(slow.promise as never).mockResolvedValueOnce(reply(2));
  notices.mockReturnValueOnce(last.promise as never);
  const { unmount } = await renderHook(() => useNewNotices(() => undefined));
  await pass(45_000);
  await act(async () => slow.resolve(reply(9)));
  expect(useFreshNotices.getState().unread).toBe(2);
  await pass(45_000);
  await unmount();
  await act(async () => last.resolve(reply(7)));
  expect(useFreshNotices.getState().unread).toBe(2);
});
