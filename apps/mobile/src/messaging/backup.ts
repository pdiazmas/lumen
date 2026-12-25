import {
  decrypt,
  encrypt,
  generateKey,
  initCrypto,
  KEY_BYTES,
  packSealed,
  unpackSealed,
} from '@lumen/crypto';
import { utf8Decode, utf8Encode } from '@lumen/messaging/client';
import { z } from 'zod';
import { secureValue } from '@/state/secureValue';
import { backupApi } from './api';
import type { MessagingRuntime } from './runtime';
import { defaultChatSettings, HistorySchema, StoredMessageSchema, type History } from './store';

interface BackupSettings {
  /** Clave de la copia en hexadecimal. Solo existe en el llavero y en el código que apunta el usuario. */
  key: string;
  auto: boolean;
  /**
   * La copia del servidor se abre con esta clave (la subió este móvil o se restauró aquí). Sin
   * comprobar todavía si no está.
   */
  owns?: boolean;
  /** Fecha de la copia del servidor cuando se comprobó `owns`: si cambia, la ha subido otro móvil. */
  ownedUpdatedAt?: string;
}

const settings = secureValue<BackupSettings>('lumen.messaging.backup');
const DAY_MS = 24 * 3600_000;

const BackupSchema = z.discriminatedUnion('v', [
  z.object({ v: z.literal(1), messages: z.array(StoredMessageSchema) }).strict(),
  HistorySchema.extend({ v: z.literal(2) }).strict(),
]);

/** Las copias antiguas solo llevan mensajes: a quien se le había escrito es un contacto conocido. */
function historyOf(backup: z.infer<typeof BackupSchema>): History {
  if (backup.v === 2) {
    const { v: _v, ...history } = backup;
    return history;
  }
  const known = new Set(backup.messages.filter((m) => m.mine).map((m) => m.peerId));
  const chats = [...known].map(defaultChatSettings);
  return { messages: backup.messages, groups: [], chats };
}

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

/** El contexto ata la copia a la cuenta: no se puede restaurar en otra. */
const context = (accountId: string) => `lumen.backup.v1:${accountId}`;

/** Código de recuperación: la clave en grupos de cuatro, para apuntarla a mano. */
export const recoveryCode = (key: string) => key.match(/.{4}/g)!.join(' ');

export function parseRecoveryCode(code: string): string | null {
  const hex = code.replace(/\s+/g, '').toLowerCase();
  return /^[0-9a-f]+$/.test(hex) && hex.length === KEY_BYTES * 2 ? hex : null;
}

export async function loadBackupSettings(): Promise<BackupSettings> {
  const current = await settings.load();
  if (current) return current;
  await initCrypto();
  const created = { key: toHex(generateKey()), auto: true };
  await settings.save(created);
  return created;
}

export async function setAutoBackup(auto: boolean): Promise<void> {
  await settings.save({ ...(await loadBackupSettings()), auto });
}

/** Cifra el historial en el móvil y sube solo los bytes cifrados (MSG-28). */
export async function backupNow(runtime: MessagingRuntime): Promise<void> {
  const { key } = await loadBackupSettings();
  const plain = utf8Encode(JSON.stringify({ v: 2, ...(await runtime.history()) }));
  const packed = packSealed(encrypt(fromHex(key), plain, context(runtime.accountId)));
  await backupApi.upload(utf8Encode(packed));
  await rememberOwned();
}

const rememberOwned = async (extra: Partial<BackupSettings> = {}) => {
  const info = await backupApi.info().catch(() => null);
  await settings.save({
    ...(await loadBackupSettings()),
    ...extra,
    owns: true,
    ownedUpdatedAt: info?.updatedAt,
  });
};

/**
 * ¿Se abre la copia del servidor con la clave de este móvil? Se comprueba una vez por copia: si la
 * del servidor ha cambiado desde entonces la ha subido otro móvil y se vuelve a mirar, para que
 * dos móviles con claves distintas no se la pisen por turnos (ROB-36).
 */
async function ownsServerBackup(accountId: string, updatedAt: string): Promise<boolean> {
  const current = await loadBackupSettings();
  if (current.owns !== undefined && current.ownedUpdatedAt === updatedAt) return current.owns;
  // Un fallo de red al bajarla no dice nada de la clave: ni una respuesta vacía o cortada: se lanza y se comprueba otro día. Solo
  // se recuerda «no es mía» cuando la copia llega y esta clave no la abre.
  const sealed = unpackSealed(utf8Decode(await backupApi.download()));
  let owns = true;
  try {
    decrypt(fromHex(current.key), sealed, context(accountId));
  } catch {
    owns = false;
  }
  await settings.save({ ...current, owns, ownedUpdatedAt: updatedAt });
  return owns;
}

/** Copia automática diaria: se hace al abrir la app si la última tiene más de un día. */
export async function backupIfDue(runtime: MessagingRuntime, now = Date.now()): Promise<void> {
  const { auto } = await loadBackupSettings();
  if (!auto) return;
  const info = await backupApi.info();
  if (!info) return backupNow(runtime);
  // Una copia hecha con otra clave es de otro móvil (el anterior): la automática no la pisa con el
  // historial vacío de uno recién estrenado. Se sustituye al restaurarla o con «Hacer copia ahora».
  if (!(await ownsServerBackup(runtime.accountId, info.updatedAt))) return;
  if (now - Date.parse(info.updatedAt) > DAY_MS) await backupNow(runtime);
}

/** Restaura con el código de recuperación en un móvil nuevo. Lanza si la clave no es la buena. */
export async function restoreBackup(runtime: MessagingRuntime, code: string): Promise<number> {
  const key = parseRecoveryCode(code);
  if (!key) throw new Error('Código no válido');
  await initCrypto();
  const sealed = unpackSealed(utf8Decode(await backupApi.download()));
  const plain = decrypt(fromHex(key), sealed, context(runtime.accountId));
  // Lo descifrado se valida igual: una copia manipulada no puede meter datos raros.
  const history = historyOf(BackupSchema.parse(JSON.parse(utf8Decode(plain))));
  await runtime.restore(history);
  await rememberOwned({ key, auto: (await settings.load())?.auto ?? true });
  return history.messages.length;
}
