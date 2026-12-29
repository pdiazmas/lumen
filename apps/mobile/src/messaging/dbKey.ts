import { initCrypto, KEY_BYTES, randomBytes, toHex } from '@lumen/crypto';
import { secureValue } from '@/state/secureValue';

export const DB_KEY = 'lumen.messaging.dbkey';
/** Clave de la base de los chats: aleatoria, en el llavero y solo en este dispositivo (SEC-16). */
export const dbKey = secureValue<string>(DB_KEY);

/** `created` dice si la clave es de ahora: solo entonces un fichero que no abre es de otra sesión. */
export async function loadOrCreateKey(): Promise<{ key: string; created: boolean }> {
  const existing = await dbKey.load();
  if (existing) return { key: existing, created: false };
  await initCrypto();
  const key = toHex(randomBytes(KEY_BYTES));
  await dbKey.save(key);
  return { key, created: true };
}
