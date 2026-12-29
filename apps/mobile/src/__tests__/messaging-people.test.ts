import type { PublicProfile } from '@lumen/contracts';
import { ApiError } from '@/api/client';
import { People } from '@/messaging/people';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

/** Nombres sin conexión y con cientos de chats (R5A-01). */
const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const person = (n: number, displayName = `P${n}`): PublicProfile => ({
  accountId: id(n),
  username: `u${n}`,
  displayName,
  verified: false,
});

function setup(store = new MemoryMessagingStore()) {
  let ahead = 0;
  const changed = jest.fn();
  const fetch = jest.fn(async (ids: string[]) => ids.map((_, i) => person(i + 1)));
  const now = () => new Date(Date.now() + ahead);
  const people = new People({ store, fetch, changed, now });
  return { people, fetch, changed, store, wait: (ms: number) => void (ahead += ms) };
}

test('quinientos chats son cinco peticiones, no quinientas', async () => {
  const { people, fetch } = setup();
  fetch.mockImplementation(async (ids) => ids.map((one) => person(Number(one.slice(-12)))));
  const all = await Promise.all(Array.from({ length: 500 }, (_, i) => people.get(id(i + 1))));
  expect(all[499]).toEqual(person(500));
  expect(fetch).toHaveBeenCalledTimes(5);
});

test('sin conexión se sigue sabiendo quién es, y al día siguiente se pone al día', async () => {
  const first = setup();
  await first.people.get(id(1));
  const next = setup(first.store);
  next.fetch.mockRejectedValue(new ApiError('NETWORK', 'sin red', 0));
  expect(await next.people.get(id(1))).toEqual(person(1));
  expect(next.fetch).not.toHaveBeenCalled();

  next.wait(25 * 3600_000);
  next.fetch.mockResolvedValue([person(1, 'Otro nombre')]);
  // Mientras llega el nuevo se enseña el que había.
  expect(next.people.peek(id(1))).toEqual(person(1));
  await jest.advanceTimersByTimeAsync(20);
  expect(next.people.peek(id(1))).toEqual(person(1, 'Otro nombre'));
  expect(next.changed).toHaveBeenCalled();
});

test('tras un fallo no se insiste con cada cambio; al volver la red se piden los que faltaban', async () => {
  const { people, fetch, changed } = setup();
  fetch.mockRejectedValueOnce(new ApiError('NETWORK', 'sin red', 0));
  await expect(expectSettled(people.get(id(1)))).resolves.toBe('NETWORK');
  for (let i = 0; i < 5; i++) expect(people.peek(id(1))).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  people.retry();
  expect(changed).toHaveBeenCalledTimes(1);
  expect(await people.get(id(1))).toEqual(person(1));
});

test('quien ya no está se olvida y no se vuelve a pedir en un rato', async () => {
  const { people, fetch, store } = setup();
  await people.get(id(1));
  fetch.mockResolvedValue([]);
  await expect(expectSettled(people.get(id(2)))).resolves.toBe('NOT_FOUND');
  expect(people.peek(id(2))).toBe('gone');
  expect(fetch).toHaveBeenCalledTimes(2);
  await people.keepOnly(new Set());
  expect(await store.listPeople()).toEqual([]);
});

/** El código del error, o el valor. */
async function expectSettled(promise: Promise<unknown>) {
  return promise.catch((error: { code: string }) => error.code);
}

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
});
afterEach(() => {
  jest.useRealTimers();
});
