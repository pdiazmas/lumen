import 'fake-indexeddb/auto';
import { MODES } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import { Blob as NodeBlob } from 'node:buffer';
import { attachmentFiles, wipeAttachmentFiles } from '@/messaging/attachments.web';
import { BrowserDb, LostTurnError } from '@/messaging/browserDb';
import { openMessagingStore, wipeMessagingStore } from '@/messaging/localStore.web';
import { MemoryMessagingStore } from '@/messaging/memoryStore';
import type { MessagingStore, StoredMessage } from '@/messaging/store';

const ME = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const message = (n: number, change: Partial<StoredMessage> = {}): StoredMessage => ({
  id: id(n),
  peerId: LAIA,
  senderId: LAIA,
  mode: 'social',
  mine: false,
  // Todos a la misma hora: manda el orden de llegada.
  sentAt: '2026-12-29T10:00:00.000Z',
  read: false,
  body: { kind: 'text', text: `secreto ${n}` },
  reactions: {},
  ...change,
});

beforeAll(() => initCrypto());
afterEach(() => wipeMessagingStore());

/** Todo lo que hay guardado en las bases del navegador, tal cual. */
async function rawRows(): Promise<{ name: string; keys: unknown[]; rows: unknown[] }[]> {
  const dbs = await indexedDB.databases();
  return Promise.all(
    dbs.map(async ({ name }) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open(name!);
        request.onsuccess = () => resolve(request.result);
      });
      const store = db.transaction('filas').objectStore('filas');
      const all = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)));
      const [keys, rows] = await Promise.all([all(store.getAllKeys()), all(store.getAll())]);
      db.close();
      return { name: name!, keys, rows };
    }),
  );
}

async function fill(store: MessagingStore) {
  await store.saveMessages([message(3), message(1), message(2, { read: true })]);
  await store.updateMessage(message(3, { body: { kind: 'text', text: 'cambiado' } }));
  await store.deleteMessages([id(1)]);
  await store.saveMessages([message(4)]);
  await store.applyChanges({ 'session:a': 'uno', 'session:b': 'dos' });
  await store.applyChanges({ 'session:a': null });
  await store.savePreferences({ readReceipts: false });
  const content = {
    v: 1 as const,
    id: id(8),
    kind: 'delete' as const,
    targetId: id(9),
    mode: 'social' as const,
    sentAt: '2026-12-29T10:00:00.000Z',
  };
  for (const n of [7, 5, 6])
    await store.hold({ id: id(n), targetId: id(9), senderId: LAIA, peerId: LAIA, content });
}

const read = async (store: MessagingStore) => ({
  messages: await store.allMessages(),
  inbox: await Promise.all(MODES.map((mode) => store.listConversations(mode))),
  records: await store.loadRecords(),
  preferences: await store.loadPreferences(),
  held: await store.allHeld(),
});

test('al volver a abrir está todo, en el mismo orden que en memoria', async () => {
  const memory = new MemoryMessagingStore();
  await fill(memory);
  const first = await openMessagingStore(ME);
  await fill(first);
  await first.close();
  expect(await read(await openMessagingStore(ME))).toEqual(await read(memory));
});

interface Row {
  sealed: Uint8Array;
}
const utf8 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

test('en el disco no queda nada legible: ni el texto, ni con quién se habla (SEC-16)', async () => {
  const store = await openMessagingStore(ME);
  await fill(store);
  const [db] = await rawRows();
  const seen = JSON.stringify(db!.keys) + db!.rows.map((r) => utf8((r as Row).sealed)).join();
  expect(db!.rows.length).toBeGreaterThan(5);
  for (const secret of ['secreto', 'cambiado', LAIA, ME, 'session:', 'messages'])
    expect(seen).not.toContain(secret);
});

test('la base de otra cuenta se borra antes de abrir la suya (ROB-09)', async () => {
  await fill(await openMessagingStore(ME));
  const onOther = jest.fn();
  const other = await openMessagingStore(LAIA, { onOther });
  expect(onOther).toHaveBeenCalledTimes(1);
  expect(await other.allMessages()).toEqual([]);
});

test('cerrar la sesión no deja ninguna base', async () => {
  await fill(await openMessagingStore(ME));
  await wipeMessagingStore();
  expect(await indexedDB.databases()).toEqual([]);
});

test('una pestaña que ha perdido el turno no puede guardar, y su memoria no se adelanta', async () => {
  const store = await openMessagingStore(ME);
  await store.saveMessages([message(1)]);
  const [{ name }] = (await indexedDB.databases()) as [{ name: string }];
  const thief = await BrowserDb.open(name, new Uint8Array(32).fill(7));
  await expect(store.saveMessages([message(2)])).rejects.toThrow(LostTurnError);
  expect(await store.allMessages()).toHaveLength(1);
  thief.close();
});

describe('adjuntos', () => {
  const POINTER = { id: id(50), type: 'file' as const, mime: 'text/html' };
  /** Las direcciones `blob:` del navegador, que aquí no existen. */
  const blobs = new Map<string, Blob>();
  const local = (content: string) => URL.createObjectURL(new Blob([content]));
  const text = (uri: string) => blobs.get(uri)!.text();

  beforeAll(() => {
    // El navegador guarda un `Blob` tal cual; la copia de aquí perdería sus métodos.
    const clone = globalThis.structuredClone;
    Object.assign(globalThis, {
      Blob: NodeBlob,
      structuredClone: (value: unknown) => (value instanceof NodeBlob ? value : clone(value)),
    });
    URL.createObjectURL = (blob) => {
      const uri = `blob:${blobs.size}`;
      blobs.set(uri, blob as Blob);
      return uri;
    };
    URL.revokeObjectURL = () => undefined;
    global.fetch = jest.fn(
      async (uri) => ({ blob: async () => blobs.get(uri as string) }) as never,
    );
  });

  test('lo que está por salir se guarda cifrado y sigue ahí al recargar', async () => {
    const store = await openMessagingStore(ME);
    const uri = await attachmentFiles.keep(local('una foto'));
    expect(await text(attachmentFiles.locate(uri))).toBe('una foto');
    // Recargar: lo de la memoria se pierde.
    wipeAttachmentFiles();
    expect(attachmentFiles.locate(uri)).toBe('');
    await store.close();
    await openMessagingStore(ME);
    await attachmentFiles.sweep([uri]);
    expect(await text(attachmentFiles.locate(uri))).toBe('una foto');
    await attachmentFiles.sweep([]);
    await expect(attachmentFiles.upload(uri)).rejects.toThrow();
  });

  test('un HTML recibido no se abre como página: podría usar la sesión', async () => {
    await openMessagingStore(ME);
    const page = '<script>alert(1)</script>';
    const uri = await attachmentFiles.keep(local(page));
    const { key, size } = JSON.parse(uri) as { key: string; size: number };
    Object.defineProperty(navigator, 'storage', {
      value: { estimate: async () => ({ usage: 0, quota: 1e9 }) },
      configurable: true,
    });
    const pointer = { ...POINTER, key, size };
    await attachmentFiles.adopt(uri, pointer);
    wipeAttachmentFiles();
    const opened = blobs.get(await attachmentFiles.download(pointer));
    expect(opened!.type).toBe('application/octet-stream');
    // El puntero dice otro tamaño: el archivo no es el anunciado.
    wipeAttachmentFiles();
    await expect(attachmentFiles.download({ ...pointer, size: size + 1 })).rejects.toThrow();
  });
});
