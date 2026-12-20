import type { ModeKey } from '@lumen/contracts';
import { initCrypto, KEY_BYTES, randomBytes } from '@lumen/crypto';
import type { RecordChanges } from '@lumen/crypto/engine';
import type { DeviceState } from '@lumen/messaging/client';
import * as SQLite from 'expo-sqlite';
import { secureValue } from '@/state/secureValue';
import type { MessagingStore, StoredMessage } from './store';

const DB_NAME = 'lumen-mensajes.db';
/** Clave de la base de datos: aleatoria, en el llavero y solo en este dispositivo (SEC-16). */
const dbKey = secureValue<string>('lumen.messaging.dbkey');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS device_state (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS signal_records (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, peer_id TEXT NOT NULL, mode TEXT NOT NULL, mine INTEGER NOT NULL,
    text TEXT NOT NULL, sent_at TEXT NOT NULL, read INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_thread ON messages (mode, peer_id, sent_at);
`;

interface MessageRow {
  id: string;
  peer_id: string;
  mode: ModeKey;
  mine: number;
  text: string;
  sent_at: string;
  read: number;
}

const toMessage = (r: MessageRow): StoredMessage => ({
  id: r.id,
  peerId: r.peer_id,
  mode: r.mode,
  mine: r.mine === 1,
  text: r.text,
  sentAt: r.sent_at,
  read: r.read === 1,
});

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function loadOrCreateKey(): Promise<string> {
  const existing = await dbKey.load();
  if (existing) return existing;
  await initCrypto();
  const key = toHex(randomBytes(KEY_BYTES));
  await dbKey.save(key);
  return key;
}

/**
 * Base de datos local cifrada con SQLCipher (MSG-01, SEC-16): estado Signal e historial.
 * Todas las consultas van parametrizadas.
 */
export async function openMessagingStore(): Promise<MessagingStore> {
  const key = await loadOrCreateKey();
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  // La clave tiene que ser lo primero que recibe la base de datos. Es hexadecimal: no hay inyección posible.
  await db.execAsync(`PRAGMA key = "x'${key}'";`);
  await db.execAsync(SCHEMA);

  return {
    async loadState() {
      const row = await db.getFirstAsync<{ state: string }>(
        'SELECT state FROM device_state WHERE id = 1',
      );
      return row ? (JSON.parse(row.state) as DeviceState) : null;
    },
    async saveState(state) {
      await db.runAsync(
        'INSERT OR REPLACE INTO device_state (id, state) VALUES (1, ?)',
        JSON.stringify(state),
      );
    },
    async loadRecords() {
      const rows = await db.getAllAsync<{ key: string; value: string }>(
        'SELECT key, value FROM signal_records',
      );
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
    async applyChanges(changes: RecordChanges) {
      await db.withExclusiveTransactionAsync(async (tx) => {
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) await tx.runAsync('DELETE FROM signal_records WHERE key = ?', k);
          else
            await tx.runAsync(
              'INSERT OR REPLACE INTO signal_records (key, value) VALUES (?, ?)',
              k,
              v,
            );
        }
      });
    },
    async saveMessages(messages) {
      await db.withExclusiveTransactionAsync(async (tx) => {
        for (const m of messages) {
          await tx.runAsync(
            'INSERT OR IGNORE INTO messages (id, peer_id, mode, mine, text, sent_at, read) VALUES (?, ?, ?, ?, ?, ?, ?)',
            m.id,
            m.peerId,
            m.mode,
            m.mine ? 1 : 0,
            m.text,
            m.sentAt,
            m.read ? 1 : 0,
          );
        }
      });
    },
    async listMessages(mode, peerId) {
      const rows = peerId
        ? await db.getAllAsync<MessageRow>(
            'SELECT * FROM messages WHERE mode = ? AND peer_id = ? ORDER BY sent_at',
            mode,
            peerId,
          )
        : await db.getAllAsync<MessageRow>(
            'SELECT * FROM messages WHERE mode = ? ORDER BY sent_at',
            mode,
          );
      return rows.map(toMessage);
    },
    async allMessages() {
      return (await db.getAllAsync<MessageRow>('SELECT * FROM messages ORDER BY sent_at')).map(
        toMessage,
      );
    },
    async markRead(mode, peerId) {
      await db.runAsync(
        'UPDATE messages SET read = 1 WHERE mode = ? AND peer_id = ?',
        mode,
        peerId,
      );
    },
  };
}

/** Al cerrar sesión el dispositivo deja de existir para el servidor: se borra todo lo local. */
export async function wipeMessagingStore(): Promise<void> {
  await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => undefined);
  await dbKey.clear();
}
