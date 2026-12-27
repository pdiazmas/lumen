/** Las cargas compartidas: qué pasa si las respuestas llegan tarde, repetidas o no llegan. */
import { AppState } from 'react-native';
import { ApiError } from '@/api/client';
import { usePaged, type Page } from '@/api/usePaged';
import { usePolling } from '@/api/usePolling';
import { useResource } from '@/api/useResource';
import { renderRouter as renderWithFakeTimers } from 'expo-router/testing-library';
import { act, renderHook } from '@/testing/render';

/** Una respuesta que se da cuando la prueba quiere. */
function later<T>() {
  let answer: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    answer = resolve;
  });
  return { promise, answer: (value: T) => act(async () => answer(value)) };
}

test('al buscar deprisa, la respuesta vieja que llega tarde no pisa a la nueva', async () => {
  const [first, second] = [later<string>(), later<string>()];
  const loads = { a: () => first.promise, ab: () => second.promise };
  const { result, rerender } = await renderHook(
    ({ q }: { q: 'a' | 'ab' }) => useResource(loads[q]),
    { initialProps: { q: 'a' } },
  );
  await rerender({ q: 'ab' });
  await second.answer('de «ab»');
  await first.answer('de «a»');
  expect(result.current.data).toBe('de «ab»');
});

test.each([
  ['sin conexión', new ApiError('NETWORK', 'Sin conexión')],
  ['con el servidor reiniciándose (R6-01)', new ApiError('INTERNAL', '', 502)],
])('%s se vuelve a pedir sola y se recupera', async (_when, failure) => {
  jest.useFakeTimers();
  const load = jest.fn(async () => 'ya está').mockRejectedValueOnce(failure);
  const { result } = await renderHook(() => useResource(load));
  expect(result.current).toMatchObject({ failed: true, missing: false, data: null });
  await act(async () => void (await jest.advanceTimersByTimeAsync(4_000)));
  expect(result.current).toMatchObject({ failed: false, data: 'ya está' });
  jest.useRealTimers();
});

test('con la red lenta, el sondeo espera a la respuesta anterior (R9B-01)', async () => {
  AppState.currentState = 'active';
  const slow = Promise.withResolvers<void>();
  const load = jest.fn(async () => undefined).mockReturnValueOnce(slow.promise as never);
  // El de Expo, sin envolver: deja puestos los temporizadores simulados desde el principio.
  await renderWithFakeTimers({
    index: function Polled() {
      usePolling(load, 1_000);
      return null;
    },
  });
  await act(async () => void (await jest.advanceTimersByTimeAsync(5_000)));
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => slow.resolve());
  await act(async () => void (await jest.advanceTimersByTimeAsync(2_000)));
  expect(load).toHaveBeenCalledTimes(3);
  jest.useRealTimers();
});

test('un «no» del servidor no se repite solo', async () => {
  jest.useFakeTimers();
  const load = jest.fn(() => Promise.reject(new ApiError('RATE_LIMITED', '', 429)));
  await renderHook(() => useResource(load));
  await act(async () => void (await jest.advanceTimersByTimeAsync(60_000)));
  expect(load).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

describe('listas por páginas', () => {
  const page = (next: string | null, ...items: string[]): Page<string> => ({ items, next });

  test('al cambiar de filtro, lo del anterior no llega tarde ni se queda si el nuevo falla', async () => {
    const slow = later<Page<string>>();
    const filters = {
      todo: async () => page(null, 'pizza'),
      lento: () => slow.promise,
      roto: () => Promise.reject(new ApiError('INTERNAL', '')),
    };
    const { result, rerender } = await renderHook(
      ({ filter }: { filter: keyof typeof filters }) => usePaged(filters[filter]),
      { initialProps: { filter: 'todo' } },
    );
    expect(result.current.items).toEqual(['pizza']);
    await rerender({ filter: 'lento' });
    await rerender({ filter: 'roto' });
    expect(result.current).toMatchObject({ items: [], failed: true });
    await slow.answer(page(null, 'sushi'));
    expect(result.current).toMatchObject({ items: [], failed: true });
  });

  test('llegar al final dos veces seguidas pide la página siguiente una sola vez', async () => {
    const more = later<Page<string>>();
    const fetchPage = jest.fn((cursor: string | null) =>
      cursor ? more.promise : Promise.resolve(page('2', 'uno')),
    );
    const { result } = await renderHook(() => usePaged(fetchPage));
    await act(async () => result.current.more());
    await act(async () => result.current.more());
    await more.answer(page(null, 'dos'));
    expect(result.current.items).toEqual(['uno', 'dos']);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
});
