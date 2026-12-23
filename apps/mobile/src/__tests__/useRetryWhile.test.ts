import { renderHook } from '@/testing/render';
import { retryWait, useRetryWhile } from '@/api/useRetryWhile';

describe('Reintentos sin conexión (AUD-58)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('la espera crece al doble hasta medio minuto', () => {
    expect([0, 1, 2, 3, 9].map(retryWait)).toEqual([4_000, 8_000, 16_000, 30_000, 30_000]);
  });

  test('repite mientras falla, sin depender de que la pantalla se pinte, y para al recuperarse', async () => {
    const retry = jest.fn();
    const { rerender } = await renderHook(
      ({ failing }: { failing: boolean }) => useRetryWhile(failing, retry),
      { initialProps: { failing: true } },
    );
    jest.advanceTimersByTime(4_000);
    expect(retry).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(8_000);
    expect(retry).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(16_000);
    expect(retry).toHaveBeenCalledTimes(3);
    await rerender({ failing: false });
    jest.advanceTimersByTime(120_000);
    expect(retry).toHaveBeenCalledTimes(3);
  });
});
