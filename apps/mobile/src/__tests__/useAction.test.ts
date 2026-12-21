import { act, renderHook } from 'expo-router/testing-library';
import { useAction } from '@/api/useAction';

describe('useAction', () => {
  test('varios toques seguidos ejecutan la acción una sola vez', async () => {
    const action = jest.fn(async () => undefined);
    const { result } = await renderHook(() => useAction(action));
    await act(async () => {
      const { run } = result.current;
      await Promise.all([run(), run(), run()]);
    });
    expect(action).toHaveBeenCalledTimes(1);
    await act(() => result.current.run());
    expect(action).toHaveBeenCalledTimes(2);
  });
});
