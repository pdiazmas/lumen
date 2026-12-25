import { existsSync, mkdtempSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMessagingStore, wipeMessagingStore } from '@/messaging/sqliteStore';
import type { StoredMessage } from '@/messaging/store';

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
  expect((await store.getChat(PEER))?.hidden).toBe(true);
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
