import { hash, initCrypto, toHex } from '@lumen/crypto';
import { BrowserDb, DamagedDbError, deleteBrowserDb } from './browserDb';
import { DB_KEY, dbKey, loadOrCreateKey } from './dbKey';
import { MemoryMessagingStore, type Change } from './memoryStore';
import type { MessagingStore, OpenOptions } from './store';
import { takeTurn } from './turn';

const PREFIX = 'lumen-mensajes-';
/** La fila que dice de qué cuenta es la base. */
const OWNER = 'cuenta';
type Stored = Change | { table: typeof OWNER; key: typeof OWNER; value: string };

const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

/**
 * Cada clave tiene su base. Las pestañas de una sesión que se recuerda comparten clave y, por tanto,
 * base; las que duran lo que la pestaña tienen cada una la suya y no se estorban.
 */
const nameOf = (key: string) => PREFIX + toHex(hash(`base:${key}`)).slice(0, 32);

let opened: BrowserMessagingStore | null = null;

/** Todo en memoria, y cada cambio guardado cifrado antes de darlo por hecho (MSG-01, SEC-16). */
class BrowserMessagingStore extends MemoryMessagingStore {
  constructor(
    readonly db: BrowserDb<Stored>,
    rows: Change[],
    private readonly release: () => void,
  ) {
    super();
    for (const row of rows) this.apply(row);
  }

  protected override persist(changes: Change[]) {
    return this.db.commit(changes);
  }

  override async close() {
    if (opened === this) opened = null;
    this.db.close();
    this.release();
  }
}

/** Los archivos cifrados de los chats abiertos. */
export function chatFiles(): BrowserDb<Stored> {
  if (!opened) throw new Error('Los chats no están abiertos en esta pestaña');
  return opened.db;
}

/** Bases de pestañas ya cerradas: su clave se fue con ellas y nadie puede leerlas. */
async function sweepAbandoned(mine: string): Promise<void> {
  // Sin saber qué bases están abiertas en otras pestañas no se borra ninguna.
  if (!navigator.locks || !indexedDB.databases) return;
  const { held = [] } = await navigator.locks.query();
  // La de la sesión que se recuerda, aunque ahora no la tenga abierta ninguna.
  const remembered = localStorage.getItem(DB_KEY);
  const inUse = new Set([mine, ...held.map((lock) => lock.name)]);
  if (remembered) inUse.add(nameOf(JSON.parse(remembered) as string));
  for (const { name } of await indexedDB.databases())
    if (name?.startsWith(PREFIX) && !inUse.has(name)) await deleteBrowserDb(name);
}

/** Abre la base de esta cuenta en cuanto ninguna otra pestaña la tiene abierta. */
export async function openMessagingStore(
  accountId: string,
  options: OpenOptions = {},
): Promise<MessagingStore> {
  await opened?.close();
  await initCrypto();
  const { key } = await loadOrCreateKey();
  const name = nameOf(key);
  const release = await takeTurn(name, options);
  let db: BrowserDb<Stored> | null = null;
  try {
    const open = async () => (db = await BrowserDb.open<Stored>(name, fromHex(key)));
    let current = await open();
    let rows = await current.load().catch((error: unknown) => {
      if (error instanceof DamagedDbError) return null;
      throw error;
    });
    const owner = rows?.find((row) => row.table === OWNER)?.value;
    // De otra cuenta (ROB-09), o dañada: el historial está en la copia y en los otros dispositivos.
    if (!rows || (rows.length && owner !== accountId)) {
      current.close();
      await deleteBrowserDb(name);
      options.onOther?.();
      current = await open();
      rows = [];
    }
    if (!rows.length) await current.commit([{ table: OWNER, key: OWNER, value: accountId }]);
    const chats = rows.filter((row): row is Change => row.table !== OWNER);
    opened = new BrowserMessagingStore(current, chats, release);
    void sweepAbandoned(name).catch(() => undefined);
    return opened;
  } catch (error) {
    (db as BrowserDb<Stored> | null)?.close();
    release();
    throw error;
  }
}

/** Al cerrar sesión el dispositivo deja de existir para el servidor: se borra todo lo local. */
export async function wipeMessagingStore(): Promise<void> {
  const key = await dbKey.load();
  // Primero la clave: sin ella no se puede leer nada, aunque lo siguiente falle.
  await dbKey.clear();
  await opened?.close();
  if (!key) return;
  await initCrypto();
  await deleteBrowserDb(nameOf(key)).catch(() => undefined);
}
