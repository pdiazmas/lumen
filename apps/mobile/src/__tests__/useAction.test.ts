import { act, renderHook } from '@/testing/render';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import '@/shell/i18n';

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

  test('un fallo del servidor enseña el código con el que soporte lo encuentra', async () => {
    const failing = (code: 'INTERNAL' | 'NOT_FOUND') => () =>
      Promise.reject(new ApiError(code, '', 500, 0, '1a2b3c4d'));
    const { result, rerender } = await renderHook(
      ({ action }: { action: () => Promise<never> }) => useAction(action),
      { initialProps: { action: failing('INTERNAL') } },
    );
    await act(() => result.current.run());
    expect(result.current.error).toMatch(/dile a soporte el código 1a2b3c4d/);
    await rerender({ action: failing('NOT_FOUND') });
    await act(() => result.current.run());
    expect(result.current.error).toBe('Algo ha ido mal. Inténtalo de nuevo.');
  });
});
