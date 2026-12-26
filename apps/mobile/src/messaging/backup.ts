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
  /** Se ha enseñado el código, o se ha dicho que ahora no: no se vuelve a avisar. */
  codeSeen?: boolean;
}

/** Antes había una sola clave por móvil: la adopta la primera cuenta que la necesita. */
const legacy = secureValue<BackupSettings>('lumen.messaging.backup');
/** Cada cuenta tiene la suya: quien entre después en el mismo móvil no la ve (PRI-09). */
const settingsOf = (accountId: string) =>
  secureValue<BackupSettings>(`lumen.messaging.backup.${accountId}`);
const DAY_MS = 24 * 3600_000;

/** El código no es el de la copia, o lo que hay dentro no es una copia. */
export class WrongBackupCodeError extends Error {}
/** La cuenta no tiene ninguna copia en el servidor. */
export class NoBackupError extends Error {}

/** Lo que no se entiende se deja fuera: un solo mensaje estropeado no impide recuperar el resto. */
const validOnly = <T>(schema: z.ZodType<T>) =>
  z.array(z.unknown()).transform((items) =>
    items.flatMap((item) => {
      const parsed = schema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  );

const messages = validOnly(StoredMessageSchema);
const BackupSchema = z.discriminatedUnion('v', [
  z.object({ v: z.literal(1), messages }).strict(),
  HistorySchema.extend({
    v: z.literal(2),
    messages,
    groups: validOnly(HistorySchema.shape.groups.element),
    chats: validOnly(HistorySchema.shape.chats.element),
  }),
]);

/** Las copias antiguas solo llevan mensajes: a quien se le había escrito es un contacto conocido. */
function historyOf(backup: z.infer<typeof BackupSchema>): History {
  if (backup.v === 2) {
    const { v: _v, ...history } = backup;
    return history;
  }
  const known = new Set(backup.messages.filter((m) => m.mine).map((m) => m.peerId));
  const chats = [...known].map((peerId) => defaultChatSettings(peerId));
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

export async function loadBackupSettings(accountId: string): Promise<BackupSettings> {
  const settings = settingsOf(accountId);
  const current = await settings.load();
  if (current) return current;
  await initCrypto();
  const old = await legacy.load();
  // La clave de antes era de una sola cuenta: se la queda la que abre su copia con ella (REG2-16).
  const mine = !!old && (await opensBackup(accountId, old.key));
  const created = mine ? old : { key: toHex(generateKey()), auto: true };
  await settings.save(created);
  if (mine) await legacy.clear();
  return created;
}

/** ¿Se abre con esta clave la copia de la cuenta? Un fallo de red se lanza: no dice nada de ella. */
async function opensBackup(accountId: string, key: string): Promise<boolean> {
  if (!(await backupApi.info())) return false;
  const sealed = unpackSealed(utf8Decode(await backupApi.download()));
  try {
    decrypt(fromHex(key), sealed, context(accountId));
    return true;
  } catch {
    return false;
  }
}

/** Borra la copia del servidor y deja de hacerla sola (ADJ2-15). */
export async function removeBackup(accountId: string): Promise<void> {
  await setAutoBackup(accountId, false);
  await backupApi.remove();
}

const update = async (accountId: string, change: Partial<BackupSettings>) =>
  settingsOf(accountId).save({ ...(await loadBackupSettings(accountId)), ...change });

export const markBackupCodeSeen = (accountId: string) => update(accountId, { codeSeen: true });

/** Hay una copia de este móvil y nadie ha visto el código con el que se abre. */
export async function backupCodeUnseen(accountId: string): Promise<boolean> {
  const settings = await settingsOf(accountId).load();
  return !!settings?.owns && !settings.codeSeen;
}

export const setAutoBackup = (accountId: string, auto: boolean) => update(accountId, { auto });

/** Cifra el historial en el móvil y sube solo los bytes cifrados (MSG-28). */
export async function backupNow(runtime: MessagingRuntime): Promise<void> {
  const { accountId } = runtime;
  const { key } = await loadBackupSettings(accountId);
  const plain = utf8Encode(JSON.stringify({ v: 2, ...(await runtime.history()) }));
  const packed = packSealed(encrypt(fromHex(key), plain, context(accountId)));
  await backupApi.upload(utf8Encode(packed));
  await rememberOwned(accountId);
}

const rememberOwned = async (accountId: string, extra: Partial<BackupSettings> = {}) => {
  const info = await backupApi.info().catch(() => null);
  await update(accountId, { ...extra, owns: true, ownedUpdatedAt: info?.updatedAt });
};

/**
 * ¿Se abre la copia del servidor con la clave de este móvil? Se comprueba una vez por copia: si la
 * del servidor ha cambiado desde entonces la ha subido otro móvil y se vuelve a mirar, para que
 * dos móviles con claves distintas no se la pisen por turnos (ROB-36).
 */
export async function ownsServerBackup(accountId: string, updatedAt: string): Promise<boolean> {
  const current = await loadBackupSettings(accountId);
  if (current.owns !== undefined && current.ownedUpdatedAt === updatedAt) return current.owns;
  // Un fallo de red al bajarla no dice nada de la clave, ni una respuesta vacía o cortada: se lanza
  // y se comprueba otro día. Solo se recuerda «no es mía» cuando la copia llega y no se abre.
  const sealed = unpackSealed(utf8Decode(await backupApi.download()));
  let owns = true;
  try {
    decrypt(fromHex(current.key), sealed, context(accountId));
  } catch {
    owns = false;
  }
  await update(accountId, { owns, ownedUpdatedAt: updatedAt });
  return owns;
}

/** Copia automática diaria: se hace al abrir la app si la última tiene más de un día. */
export async function backupIfDue(runtime: MessagingRuntime, now = Date.now()): Promise<void> {
  const { auto } = await loadBackupSettings(runtime.accountId);
  if (!auto) return;
  const info = await backupApi.info();
  if (!info) return backupNow(runtime);
  // Una copia hecha con otra clave es de otro móvil (el anterior): la automática no la pisa con el
  // historial vacío de uno recién estrenado. Se sustituye al restaurarla o confirmándolo a mano.
  if (!(await ownsServerBackup(runtime.accountId, info.updatedAt))) return;
  if (now - Date.parse(info.updatedAt) > DAY_MS) await backupNow(runtime);
}

/** Abre y valida lo descargado: una copia manipulada no puede meter datos raros. */
function openBackup(packed: Uint8Array, key: string, accountId: string): History {
  try {
    const plain = decrypt(fromHex(key), unpackSealed(utf8Decode(packed)), context(accountId));
    return historyOf(BackupSchema.parse(JSON.parse(utf8Decode(plain))));
  } catch {
    throw new WrongBackupCodeError();
  }
}

/** Restaura con el código de recuperación en un móvil nuevo. Devuelve cuántos mensajes trae. */
export async function restoreBackup(runtime: MessagingRuntime, code: string): Promise<number> {
  const { accountId } = runtime;
  const key = parseRecoveryCode(code);
  if (!key) throw new WrongBackupCodeError();
  await initCrypto();
  if (!(await backupApi.info())) throw new NoBackupError();
  const history = openBackup(await backupApi.download(), key, accountId);
  await runtime.restore(history);
  await rememberOwned(accountId, { key, codeSeen: true });
  return history.messages.length;
}
