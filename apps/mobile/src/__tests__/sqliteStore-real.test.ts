import { existsSync, mkdtempSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMessagingStore, wipeMessagingStore } from '@/messaging/sqliteStore';
import {
  type Conversation,
  type MessagingStore,
  type StoredMessage,
  HELD_PER_SENDER,
} from '@/messaging/store';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

/**
 * La base local sobre SQLite de verdad: lo que solo se ve con transacciones reales (ROB-01, 02, 09).
 * Cada llamada es asíncrona y va en fila por la conexión, como en expo-sqlite.
 */
const mockDir = mkdtempSync(join(tmpdir(), 'lumen-db-'));
const mockFailures = { close: false, param: '' };
jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = jest.requireActual('node:sqlite') as typeof import('node:sqlite');
  const { unlinkSync: remove } = jest.requireActual('node:fs') as typeof import('node:fs');
  const open = (name: string) => {
    const db = new DatabaseSync(`${mockDir}/${name}`);
    let queue: Promise<unknown> = Promise.resolve();
    const job = <T>(run: () => T): Promise<T> => {
      const next = queue.then(() => new Promise((r) => setImmediate(r))).then(run);
      queue = next.catch(() => undefined);
      return next;
    };
    const api = {
      execAsync: (sql: string) => job(() => void (sql.startsWith('PRAGMA key') || db.exec(sql))),
      runAsync: (sql: string, ...params: string[]) =>
        job(() => {
          if (mockFailures.param && params[0] === mockFailures.param) throw new Error('disk full');
          db.prepare(sql).run(...params);
        }),
      getAllAsync: (sql: string, ...params: string[]) => job(() => db.prepare(sql).all(...params)),
      getFirstAsync: (sql: string, ...params: string[]) =>
        job(() => db.prepare(sql).get(...params) ?? null),
      withTransactionAsync: async (run: () => Promise<void>) => {
        try {
          await api.execAsync('BEGIN');
          await run();
          await api.execAsync('COMMIT');
        } catch (error) {
          await api.execAsync('ROLLBACK');
          throw error;
        }
      },
      closeAsync: () =>
        job(() => {
          if (mockFailures.close) throw new Error('unable to close');
          db.close();
        }),
    };
    return api;
  };
  return {
    defaultDatabaseDirectory: mockDir,
    openDatabaseAsync: async (name: string) => open(name),
    deleteDatabaseAsync: async (name: string) => remove(`${mockDir}/${name}`),
  };
});

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ME = id(901);
const PEER = id(902);
const message = (n: number): StoredMessage => ({
  id: id(n),
  peerId: PEER,
  senderId: PEER,
  mode: 'social',
  mine: false,
  sentAt: new Date(1.7e12 + n).toISOString(),
  read: false,
  body: { kind: 'text', text: `t${n}` },
  reactions: {},
});
const turn = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  Object.assign(mockFailures, { close: false, param: '' });
  const file = join(mockDir, 'lumen-mensajes.db');
  if (existsSync(file)) unlinkSync(file);
});

test('un borrado que llega mientras se marca como leído no se deshace', async () => {
  const store = await openMessagingStore(ME);
  await store.saveMessages(Array.from({ length: 100 }, (_, i) => message(i)));
  const reading = store.markRead('social', PEER);
  while (!(await store.getMessage(id(5)))!.read) await turn();
  await store.updateMessage({ ...message(99), body: { kind: 'deleted' } });
  await reading;
  expect((await store.getMessage(id(99)))!.body.kind).toBe('deleted');
});

test('lo guardado durante una transacción ajena que falla no se pierde', async () => {
  const store = await openMessagingStore(ME);
  mockFailures.param = 'session:falla';
  const keys = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, 'v']));
  const failing = store.applyChanges({ ...keys, 'session:falla': 'x' }).catch(() => 'fallo');
  await turn();
  await store.saveChat({ peerId: PEER, timer: null, hidden: true, accepted: true });
  expect(await failing).toBe('fallo');
  expect((await store.getChat('social', PEER))?.hidden).toBe(true);
  expect(await store.loadRecords()).toEqual({});
});

test('la cuenta siguiente no ve los chats aunque la base no se pudiera cerrar al salir', async () => {
  await (await openMessagingStore(ME)).saveMessages([message(1)]);
  mockFailures.close = true;
  await wipeMessagingStore();
  mockFailures.close = false;
  expect(await (await openMessagingStore(PEER)).allMessages()).toEqual([]);
});

test('una base que se quedó de otra cuenta se borra al abrirla; la propia se conserva', async () => {
  await (await openMessagingStore(ME)).saveMessages([message(1)]);
  expect(await (await openMessagingStore(ME)).allMessages()).toHaveLength(1);
  expect(await (await openMessagingStore(PEER)).allMessages()).toEqual([]);
});

test('la bandeja, la página de un chat y los caducados salen igual que recorriendo el historial', async () => {
  const store = await openMessagingStore(ME);
  const memory = new MemoryMessagingStore();
  const messages = Array.from({ length: 300 }, (_, i): StoredMessage => ({
    ...message(i),
    // Siete chats en dos modos, con horas repetidas, leídos, propios y temporales mezclados.
    peerId: id(800 + (i % 7)),
    mode: i % 5 ? 'social' : 'work',
    sentAt: new Date(1.7e12 + ((i * 37) % 90) * 1000).toISOString(),
    mine: i % 4 === 0,
    read: i % 3 === 0,
    ...(i % 11 ? {} : { expiresAt: new Date(1.7e12 + i * 1000).toISOString() }),
  }));
  for (const target of [store, memory]) await target.saveMessages(messages);
  const now = new Date(1.7e12 + 150_000).toISOString();
  const everything = async (s: MessagingStore) => ({
    social: await s.listConversations('social'),
    work: await s.listConversations('work'),
    dating: await s.listConversations('dating'),
    page: await s.recentMessages('social', id(803), 10),
    expired: (await s.expiredMessages(now)).map((m) => m.id).sort(),
    read: await s.markRead('social', id(803)),
    again: await s.markRead('social', id(803)),
  });
  const byPeer = (list: Conversation[]) =>
    [...list].sort((a, b) => a.peerId.localeCompare(b.peerId));
  const [real, expected] = [await everything(store), await everything(memory)];
  for (const mode of ['social', 'work'] as const) real[mode] = byPeer(real[mode]);
  for (const mode of ['social', 'work'] as const) expected[mode] = byPeer(expected[mode]);
  expect(real).toEqual(expected);
  expect(real.page).toHaveLength(10);
  expect(real.read.length).toBeGreaterThan(0);
  expect(real.again).toEqual([]);
});

test('lo retenido y los archivos compartidos dan lo mismo que en memoria (SEC2-10, SEC2-16)', async () => {
  const uuid = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
  const [target, laia, eva, file] = [uuid(1), uuid(2), uuid(3), uuid(4)];
  const run = async (store: MessagingStore) => {
    const hold = (n: number, senderId: string) =>
      store.hold({
        id: uuid(1000 + n),
        targetId: target,
        senderId,
        peerId: senderId,
        content: {} as never,
      });
    await hold(0, laia);
    for (let n = 1; n <= HELD_PER_SENDER + 10; n++) await hold(n, eva);
    await store.dropHeld(uuid(1010 + HELD_PER_SENDER));
    await store.saveMessages([
      {
        id: uuid(5),
        peerId: laia,
        senderId: laia,
        mode: 'social',
        mine: false,
        sentAt: '2026-01-01T00:00:00.000Z',
        read: true,
        body: {
          kind: 'attachment',
          attachment: { id: file, key: 'k', size: 1, type: 'image', mime: 'image/jpeg' },
        },
        reactions: {},
      },
    ]);
    const used = [await store.usesAttachment(file), await store.usesAttachment(uuid(6))];
    await store.deleteMessages([uuid(5)]);
    return {
      held: (await store.listHeld(target)).map((h) => h.id),
      used: [...used, await store.usesAttachment(file)],
    };
  };
  const real = await run(await openMessagingStore(ME));
  expect(real).toEqual(await run(new MemoryMessagingStore()));
  expect([real.held.length, real.used]).toEqual([HELD_PER_SENDER, [true, false, false]]);
});

test('guardar otra vez un mensaje no pisa lo que ya le ha pasado, y cambiar uno borrado no lo revive', async () => {
  for (const store of [await openMessagingStore(ME), new MemoryMessagingStore()]) {
    await store.saveMessages([message(77)]);
    await store.updateMessage({ ...message(77), body: { kind: 'deleted' } });
    await store.saveMessages([message(77)]);
    expect((await store.getMessage(id(77)))!.body).toEqual({ kind: 'deleted' });
    await store.updateMessage(message(78));
    expect(await store.getMessage(id(78))).toBeNull();
  }
});
