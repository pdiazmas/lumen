import { ApiError } from '@/api/client';
import { useSearchResults, type SearchCount } from '@/shell/useSearchResults';
import { act, renderHook, waitFor } from '@testing-library/react-native';

/** Fuera de una pantalla no hay a qué volver. */
jest.mock('@/api/visible', () => ({ useVisibleRefresh: jest.fn() }));

test('lo encontrado con otro texto no se cuenta como resultado del nuevo (A3-02)', async () => {
  jest.useFakeTimers();
  const counts: SearchCount[] = [];
  const onFound = (count: SearchCount) => void counts.push(count);
  const search = async (q: string) => (q === 'pan' ? ['a', 'b'] : []);
  const wait = () => act(async () => void (await jest.advanceTimersByTimeAsync(1_000)));
  const { result, rerender, unmount } = await renderHook(
    ({ q }: { q: string }) => useSearchResults(q, search, onFound),
    { initialProps: { q: 'pan' } },
  );
  await wait();
  await rerender({ q: 'pantalón' });
  // Siguen a la vista, para no parpadear, hasta que llega lo nuevo.
  expect(result.current).toEqual(['a', 'b']);
  await wait();
  expect(counts).toEqual([null, 2, null, 0]);
  await unmount();
  jest.useRealTimers();
});

test('un pilar en pausa no aporta nada y no se da por fallido (R4B-06)', async () => {
  const counts: SearchCount[] = [];
  const onFound = (count: SearchCount) => void counts.push(count);
  const search = () => Promise.reject(new ApiError('PILLAR_DISABLED', '', 404));
  const { unmount } = await renderHook(() => useSearchResults<string>('pan', search, onFound));
  await waitFor(() => expect(counts.at(-1)).toBe(0));
  await unmount();
});
