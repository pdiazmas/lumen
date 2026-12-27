import { ApiError } from '@/api/client';
import { usePaged, type Page } from '@/api/usePaged';
import { useResource } from '@/api/useResource';
import { useSearchResults, type SearchCount } from '@/shell/useSearchResults';
import { act, renderHook } from '@/testing/render';

/** Fuera de una pantalla no hay a qué volver. */
jest.mock('@/api/visible', () => ({ useVisibleRefresh: jest.fn() }));

const offline = new ApiError('NETWORK', 'Sin conexión');
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('una lista que no carga se vuelve a pedir sola; si falla lo siguiente, lo que había sigue', async () => {
  const page = (next: string | null, ...items: string[]): Page<string> => ({ items, next });
  const fetchPage = jest
    .fn<Promise<Page<string>>, [string | null]>()
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(page('2', 'uno'))
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(page(null, 'dos'));
  const { result } = await renderHook(() => usePaged(fetchPage));
  expect(result.current).toMatchObject({ failed: true, moreFailed: false });
  await pass(4_000);
  expect(result.current).toMatchObject({ items: ['uno'], failed: false });
  await act(async () => result.current.more());
  expect(result.current).toMatchObject({ items: ['uno'], failed: false, moreFailed: true });
  await act(async () => result.current.more());
  expect(result.current).toMatchObject({ items: ['uno', 'dos'], moreFailed: false });
});

test('lo que no existía y ahora sí deja de darse por perdido', async () => {
  const load = jest.fn(async () => 'ya está').mockRejectedValueOnce(new ApiError('NOT_FOUND', ''));
  const { result } = await renderHook(() => useResource(load));
  expect(result.current).toMatchObject({ failed: true, missing: true });
  await act(() => result.current.reload());
  expect(result.current).toMatchObject({ failed: false, missing: false, data: 'ya está' });
});

test('buscar sin red se repite solo al volver, y lo que llega tarde no pisa lo nuevo', async () => {
  let answer: (found: string[]) => void = () => undefined;
  const slow = new Promise<string[]>((resolve) => (answer = resolve));
  const search = jest.fn((q: string) => (q === 'pan' ? slow : Promise.resolve(['sushi'])));
  search.mockRejectedValueOnce(offline);
  const counts: SearchCount[] = [];
  const onFound = (count: SearchCount) => void counts.push(count);
  const { result, rerender, unmount } = await renderHook(
    ({ q }: { q: string }) => useSearchResults(q, search, onFound),
    { initialProps: { q: 'sushi' } },
  );
  await pass(1_000);
  expect(counts.at(-1)).toBe('failed');
  await pass(4_000);
  expect(counts.at(-1)).toBe(1);
  await rerender({ q: 'pan' });
  await pass(1_000);
  await rerender({ q: 'sushi' });
  await pass(1_000);
  await act(async () => answer(['pan', 'pan de molde']));
  expect(result.current).toEqual(['sushi']);
  await unmount();
});
