import { initCrypto, KEY_BYTES, randomBytes } from '@lumen/crypto';
import type { RecordChanges } from '@lumen/crypto/engine';
import type { DeviceState } from '@lumen/messaging/client';
import { File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { secureValue } from '@/state/secureValue';
import {
  DEFAULT_PREFERENCES,
  HELD_MAX,
  type CallRecord,
  type ChatSettings,
  type GroupRecord,
  type Held,
  type MessagingStore,
  type Outgoing,
  type Preferences,
  type StoredMessage,
} from './store';
import { migrate } from './schemaVersion';

const DB_NAME = 'lumen-mensajes.db';
const DAMAGED_NAME = 'lumen-mensajes.danada.db';
/** Clave de la base de datos: aleatoria, en el llavero y solo en este dispositivo (SEC-16). */
const dbKey = secureValue<string>('lumen.messaging.dbkey');

/**
 * Pasos del esquema, en orden. El primero vale también para las bases creadas antes de llevar
 * versión (todo es «si no existe»). Un cambio nuevo se añade al final; los publicados no se tocan.
 */
const SCHEMA_V1 = `
  CREATE TABLE IF NOT EXISTS device_state (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL);
  DROP TABLE IF EXISTS signal_records;
  CREATE TABLE IF NOT EXISTS e2e_records (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, peer_id TEXT NOT NULL, mode TEXT NOT NULL, sent_at TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_thread ON messages (mode, peer_id, sent_at);
  CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chats (peer_id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, data TEXT NOT NULL);
`;
/** Bandeja de salida y lo que llegó antes de tiempo. `seq` y `rowid` conservan el orden. */
const SCHEMA_V2 = `
  CREATE TABLE outbox (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE INDEX outbox_order ON outbox (seq);
  CREATE TABLE held (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, target_id TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX held_target ON held (target_id);
  CREATE TABLE owner (id INTEGER PRIMARY KEY CHECK (id = 1), account_id TEXT NOT NULL);
`;
const SCHEMA_STEPS = [SCHEMA_V1, SCHEMA_V2] as const;

const toMessage = (r: { data: string }) => JSON.parse(r.data) as StoredMessage;
const SELECT = 'SELECT data FROM messages';

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** `created` dice si la clave es de ahora: solo entonces un fichero que no abre es de otra sesión. */
async function loadOrCreateKey(): Promise<{ key: string; created: boolean }> {
  const existing = await dbKey.load();
  if (existing) return { key: existing, created: false };
  await initCrypto();
  const key = toHex(randomBytes(KEY_BYTES));
  await dbKey.save(key);
  return { key, created: true };
}

/**
 * Con la clave de siempre, un fichero que no abre está dañado (ROB-38): no se borra, se aparta con
 * otro nombre por si se puede recuperar, y la mensajería sigue con una base vacía y la misma clave.
 */
function setAside(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = new File(SQLite.defaultDatabaseDirectory as string, `${DB_NAME}${suffix}`);
    if (!file.exists) continue;
    const target = new File(SQLite.defaultDatabaseDirectory as string, `${DAMAGED_NAME}${suffix}`);
    if (target.exists) target.delete();
    file.move(target);
  }
}

/** La conexión abierta, para cerrarla antes de borrar el fichero al salir. */
let opened: SQLite.SQLiteDatabase | null = null;

async function openWithKey(key: string): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  try {
    // La clave tiene que ser lo primero que recibe la base de datos. Es hexadecimal: no hay
    // inyección posible. Si falla, la conexión también se cierra (ROB-39).
    await db.execAsync(`PRAGMA key = "x'${key}'";`);
    await migrate(db, SCHEMA_STEPS);
    return db;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

/**
 * ¿La base es de esta cuenta? (ROB-09) No basta con borrarla al salir: si el borrado no llega a
 * hacerse, la cuenta siguiente vería los chats de la anterior. Una base sin dueño es de antes de
 * llevar la cuenta: se queda con la que la abre.
 */
async function belongsTo(db: SQLite.SQLiteDatabase, accountId: string): Promise<boolean> {
  await db.runAsync('INSERT OR IGNORE INTO owner (id, account_id) VALUES (1, ?)', accountId);
  const row = await db.getFirstAsync<{ account_id: string }>(
    'SELECT account_id FROM owner WHERE id = 1',
  );
  return !row || row.account_id === accountId;
}

/** SQLCipher dice «file is not a database» (código 26) cuando la clave no es la del fichero. */
const isWrongKey = (error: unknown) =>
  error instanceof Error && /not a database|NOTADB/i.test(error.message);

/**
 * Base de datos local cifrada con SQLCipher (MSG-01, SEC-16): estado de Olm e historial.
 * Todas las consultas van parametrizadas. Si el fichero no se abre con la clave del llavero (quedó
 * de una sesión anterior), no se puede leer: se borra y se empieza de cero. Si la clave era la de
 * siempre, el fichero está dañado: se aparta sin borrarlo.
 */
export async function openMessagingStore(accountId: string): Promise<MessagingStore> {
  const { key, created } = await loadOrCreateKey();
  const db = await openWithKey(key).catch(async (error: unknown) => {
    // Solo se borra si la clave no abre el fichero. Con cualquier otro fallo (disco lleno, fichero
    // ocupado) se deja como está y la mensajería lo vuelve a intentar: borrar perdía el historial.
    if (!isWrongKey(error)) throw error;
    if (created) await SQLite.deleteDatabaseAsync(DB_NAME);
    else setAside();
    return openWithKey(key);
  });
  opened = db;
  if (!(await belongsTo(db, accountId))) {
    await wipeMessagingStore();
    return openMessagingStore(accountId);
  }

  // withExclusiveTransactionAsync abre otra conexión, que no tiene la clave de SQLCipher y falla
  // con «file is not a database». Las transacciones van en esta conexión, una detrás de otra.
  let queue: Promise<unknown> = Promise.resolve();
  const transaction = (run: (tx: SQLite.SQLiteDatabase) => Promise<void>): Promise<void> => {
    const next = queue.then(() => db.withTransactionAsync(() => run(db)));
    queue = next.catch(() => undefined);
    return next;
  };

  /** Una escritura suelta espera su turno: dentro de una transacción ajena se desharía con ella. */
  const write = (sql: string, ...params: SQLite.SQLiteBindValue[]) =>
    transaction(async (tx) => void (await tx.runAsync(sql, ...params)));

  return {
    async loadState() {
      const row = await db.getFirstAsync<{ state: string }>(
        'SELECT state FROM device_state WHERE id = 1',
      );
      return row ? (JSON.parse(row.state) as DeviceState) : null;
    },
    async saveState(state) {
      await write(
        'INSERT OR REPLACE INTO device_state (id, state) VALUES (1, ?)',
        JSON.stringify(state),
      );
    },
    async loadRecords() {
      const rows = await db.getAllAsync<{ key: string; value: string }>(
        'SELECT key, value FROM e2e_records',
      );
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
    async applyChanges(changes: RecordChanges) {
      await transaction(async (tx) => {
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) await tx.runAsync('DELETE FROM e2e_records WHERE key = ?', k);
          else
            await tx.runAsync(
              'INSERT OR REPLACE INTO e2e_records (key, value) VALUES (?, ?)',
              k,
              v,
            );
        }
      });
    },
    async saveMessages(messages) {
      await transaction(async (tx) => {
        for (const m of messages) {
          await tx.runAsync(
            'INSERT OR IGNORE INTO messages (id, peer_id, mode, sent_at, data) VALUES (?, ?, ?, ?, ?)',
            m.id,
            m.peerId,
            m.mode,
            m.sentAt,
            JSON.stringify(m),
          );
        }
      });
    },
    async updateMessage(m) {
      await write('UPDATE messages SET data = ? WHERE id = ?', JSON.stringify(m), m.id);
    },
    async getMessage(id) {
      const row = await db.getFirstAsync<{ data: string }>(`${SELECT} WHERE id = ?`, id);
      return row ? toMessage(row) : null;
    },
    async listMessages(mode, peerId) {
      const rows = peerId
        ? await db.getAllAsync<{ data: string }>(
            `${SELECT} WHERE mode = ? AND peer_id = ? ORDER BY sent_at`,
            mode,
            peerId,
          )
        : await db.getAllAsync<{ data: string }>(`${SELECT} WHERE mode = ? ORDER BY sent_at`, mode);
      return rows.map(toMessage);
    },
    async allMessages() {
      return (await db.getAllAsync<{ data: string }>(`${SELECT} ORDER BY sent_at`)).map(toMessage);
    },
    async markRead(mode, peerId) {
      await transaction(async (tx) => {
        const rows = await tx.getAllAsync<{ data: string }>(
          `${SELECT} WHERE mode = ? AND peer_id = ?`,
          mode,
          peerId,
        );
        for (const m of rows.map(toMessage).filter((m) => !m.read)) {
          await tx.runAsync(
            'UPDATE messages SET data = ? WHERE id = ?',
            JSON.stringify({ ...m, read: true }),
            m.id,
          );
        }
      });
    },
    async saveGroup(group) {
      await write(
        'INSERT INTO groups (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data',
        group.id,
        JSON.stringify(group),
      );
    },
    async getGroup(id) {
      const row = await db.getFirstAsync<{ data: string }>(
        'SELECT data FROM groups WHERE id = ?',
        id,
      );
      return row ? (JSON.parse(row.data) as GroupRecord) : null;
    },
    async deleteMessages(ids) {
      await transaction(async (tx) => {
        for (const id of ids) await tx.runAsync('DELETE FROM messages WHERE id = ?', id);
      });
    },
    async getChat(peerId) {
      const row = await db.getFirstAsync<{ data: string }>(
        'SELECT data FROM chats WHERE peer_id = ?',
        peerId,
      );
      return row ? (JSON.parse(row.data) as ChatSettings) : null;
    },
    async saveChat(settings) {
      await write(
        'INSERT INTO chats (peer_id, data) VALUES (?, ?) ON CONFLICT (peer_id) DO UPDATE SET data = excluded.data',
        settings.peerId,
        JSON.stringify(settings),
      );
    },
    async listGroups() {
      const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM groups');
      return rows.map((r) => JSON.parse(r.data) as GroupRecord);
    },
    async listOutgoing() {
      const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM outbox ORDER BY seq');
      return rows.map((r) => JSON.parse(r.data) as Outgoing);
    },
    async saveOutgoing(item) {
      await write(
        'INSERT INTO outbox (id, seq, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data',
        item.id,
        item.seq,
        JSON.stringify(item),
      );
    },
    async deleteOutgoing(id) {
      await write('DELETE FROM outbox WHERE id = ?', id);
    },
    async hold(item) {
      await transaction(async (tx) => {
        await tx.runAsync(
          'INSERT OR IGNORE INTO held (id, target_id, data) VALUES (?, ?, ?)',
          item.id,
          item.targetId,
          JSON.stringify(item),
        );
        await tx.runAsync(
          'DELETE FROM held WHERE seq NOT IN (SELECT seq FROM held ORDER BY seq DESC LIMIT ?)',
          HELD_MAX,
        );
      });
    },
    async takeHeld(targetId) {
      const rows = await db.getAllAsync<{ data: string }>(
        'SELECT data FROM held WHERE target_id = ? ORDER BY seq',
        targetId,
      );
      if (rows.length) await write('DELETE FROM held WHERE target_id = ?', targetId);
      return rows.map((r) => JSON.parse(r.data) as Held);
    },
    async listChats() {
      const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM chats');
      return rows.map((r) => JSON.parse(r.data) as ChatSettings);
    },
    async loadPreferences() {
      const row = await db.getFirstAsync<{ data: string }>(
        'SELECT data FROM preferences WHERE id = 1',
      );
      return row ? (JSON.parse(row.data) as Preferences) : DEFAULT_PREFERENCES;
    },
    async saveCall(call) {
      await write(
        'INSERT INTO calls (id, started_at, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data',
        call.id,
        call.startedAt,
        JSON.stringify(call),
      );
    },
    async listCalls() {
      const rows = await db.getAllAsync<{ data: string }>(
        'SELECT data FROM calls ORDER BY started_at DESC',
      );
      return rows.map((r) => JSON.parse(r.data) as CallRecord);
    },
    async savePreferences(preferences) {
      await write(
        'INSERT OR REPLACE INTO preferences (id, data) VALUES (1, ?)',
        JSON.stringify(preferences),
      );
    },
  };
}

/** Al cerrar sesión el dispositivo deja de existir para el servidor: se borra todo lo local. */
export async function wipeMessagingStore(): Promise<void> {
  // Primero la clave: sin ella el fichero ya no se puede leer, aunque algo de lo siguiente falle.
  await dbKey.clear();
  // Con la conexión abierta, el fichero no se puede borrar.
  await opened?.closeAsync().catch(() => undefined);
  opened = null;
  await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => undefined);
}
