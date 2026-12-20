import { IdSchema, IsoDateTimeSchema, MAX_TEXT_LENGTH, ModeKeySchema } from '@lumen/contracts';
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

interface BackupSettings {
  /** Clave de la copia en hexadecimal. Solo existe en el llavero y en el código que apunta el usuario. */
  key: string;
  auto: boolean;
}

const settings = secureValue<BackupSettings>('lumen.messaging.backup');
const DAY_MS = 24 * 3600_000;

const StoredMessageSchema = z
  .object({
    id: IdSchema,
    peerId: IdSchema,
    mode: ModeKeySchema,
    mine: z.boolean(),
    text: z.string().max(MAX_TEXT_LENGTH),
    sentAt: IsoDateTimeSchema,
    read: z.boolean(),
  })
  .strict();
const BackupSchema = z.object({ v: z.literal(1), messages: z.array(StoredMessageSchema) }).strict();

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
  const plain = utf8Encode(JSON.stringify({ v: 1, messages: await runtime.allMessages() }));
  const packed = packSealed(encrypt(fromHex(key), plain, context(runtime.accountId)));
  await backupApi.upload(utf8Encode(packed));
}

/** Copia automática diaria: se hace al abrir la app si la última tiene más de un día. */
export async function backupIfDue(runtime: MessagingRuntime, now = Date.now()): Promise<void> {
  const { auto } = await loadBackupSettings();
  if (!auto) return;
  const info = await backupApi.info();
  if (!info || now - Date.parse(info.updatedAt) > DAY_MS) await backupNow(runtime);
}

/** Restaura con el código de recuperación en un móvil nuevo. Lanza si la clave no es la buena. */
export async function restoreBackup(runtime: MessagingRuntime, code: string): Promise<number> {
  const key = parseRecoveryCode(code);
  if (!key) throw new Error('Código no válido');
  await initCrypto();
  const sealed = unpackSealed(utf8Decode(await backupApi.download()));
  const plain = decrypt(fromHex(key), sealed, context(runtime.accountId));
  // Lo descifrado se valida igual: una copia manipulada no puede meter datos raros.
  const { messages } = BackupSchema.parse(JSON.parse(utf8Decode(plain)));
  await runtime.restore(messages);
  await settings.save({ key, auto: (await settings.load())?.auto ?? true });
  return messages.length;
}
