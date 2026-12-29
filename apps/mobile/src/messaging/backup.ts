import {
  decrypt,
  encrypt,
  generateKey,
  initCrypto,
  KEY_BYTES,
  packSealed,
  toHex,
  unpackSealed,
} from '@lumen/crypto';
import { utf8Decode, utf8Encode } from '@lumen/messaging/client';
import { Platform } from 'react-native';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { secureValue } from '@/state/secureValue';
import { isRemembered } from '@/state/webStorage';
import { backupApi } from './api';
import type { MessagingRuntime } from './runtime';
import { defaultChatSettings, HistorySchema, StoredMessageSchema, type History } from './store';

interface BackupSettings {
  /** Clave de la copia en hexadecimal. Solo existe en el llavero y en el código que apunta el usuario. */
  key: string;
  auto: boolean;
  /** Se ha enseñado el código, o se ha dicho que ahora no: no se vuelve a avisar. */
  codeSeen?: boolean;
  /** El código está también fuera de aquí: apuntado por la persona, o en el móvil que lo pasó. */
  codeElsewhere?: boolean;
  /** Ha llegado con la clave de otro móvil: al arrancar se recuperan los chats de su copia (D-290). */
  restore?: boolean;
}

/** Una clave que se va al cerrar la pestaña dejaría una copia que nadie puede abrir (D-289). */
const keyLasts = () => Platform.OS !== 'web' || isRemembered();

/** Antes había una sola clave por móvil: la adopta la primera cuenta que la necesita. */
const legacy = secureValue<BackupSettings>('lumen.messaging.backup');
/** Cada cuenta tiene la suya: quien entre después en el mismo móvil no la ve (PRI-09). */
const settingsOf = (accountId: string) =>
  secureValue<BackupSettings>(`lumen.messaging.backup.${accountId}`);
const DAY_MS = 24 * 3600_000;

/** El código no abre la copia. */
export class WrongBackupCodeError extends Error {}
/** El código la abre, pero la hizo una versión de LUMEN más nueva que esta. */
export class NewerBackupError extends Error {}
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
  const info = old && (await backupApi.info());
  const mine = !!old && !!info && !!openBackup(await download(info), old.key, accountId);
  const created = mine ? old : { key: toHex(generateKey()), auto: keyLasts() };
  await settings.save(created);
  if (mine) await legacy.clear();
  return created;
}

type BackupInfo = NonNullable<Awaited<ReturnType<typeof backupApi.info>>>;

/** Una descarga cortada no dice nada de la clave ni de lo que hay dentro: es un fallo de red. */
async function download({ size }: BackupInfo): Promise<Uint8Array> {
  const packed = await backupApi.download();
  if (packed.length !== size) throw new ApiError('NETWORK', 'Copia incompleta');
  return packed;
}

/** Lo que lleva la copia dentro, o null si esa clave no la abre. */
function openBackup(packed: Uint8Array, key: string, accountId: string): Uint8Array | null {
  try {
    return decrypt(fromHex(key), unpackSealed(utf8Decode(packed)), context(accountId));
  } catch {
    return null;
  }
}

/** Valida lo que lleva dentro: una copia manipulada no puede meter datos raros. */
function readBackup(plain: Uint8Array): { history: History; skipped: number } {
  const raw = JSON.parse(utf8Decode(plain)) as Record<string, unknown>;
  const parsed = BackupSchema.safeParse(raw);
  if (!parsed.success) throw new NewerBackupError();
  const history = historyOf(parsed.data);
  const count = (list: unknown) => (Array.isArray(list) ? list.length : 0);
  const skipped =
    count(raw.messages) - history.messages.length + (count(raw.groups) - history.groups.length);
  return { history, skipped };
}

/** Borra la copia del servidor y deja de hacerla sola (ADJ2-15). */
export async function removeBackup(runtime: MessagingRuntime): Promise<void> {
  await backupApi.remove();
  await setAutoBackup(runtime.accountId, false);
  await runtime.noteBackup(undefined);
}

const update = async (accountId: string, change: Partial<BackupSettings>) =>
  settingsOf(accountId).save({ ...(await loadBackupSettings(accountId)), ...change });

/**
 * El aviso de la bandeja lo lee con los cambios de la mensajería. `shown`: se ha enseñado el código, y
 * no solo se ha dicho que ahora no.
 */
export async function markBackupCodeSeen(runtime: MessagingRuntime, shown = false): Promise<void> {
  await update(runtime.accountId, { codeSeen: true, ...(shown ? { codeElsewhere: true } : {}) });
  await runtime.noteBackup((await runtime.preferences()).backup);
}

/**
 * Lo que hay que decir de la copia en la bandeja, sin preguntar al servidor: que nadie ha visto el
 * código que la abre, o que la que hay no es de este móvil y no se está haciendo ninguna.
 */
export async function backupNotice(runtime: MessagingRuntime): Promise<'code' | 'restore' | null> {
  const { backup } = await runtime.preferences();
  const settings = await settingsOf(runtime.accountId).load();
  if (!backup || !settings) return null;
  if (backup.mine) return settings.codeSeen ? null : 'code';
  return settings.auto ? 'restore' : null;
}

export const setAutoBackup = (accountId: string, auto: boolean) => update(accountId, { auto });

/** Cifra el historial en el móvil y sube solo los bytes cifrados (MSG-28). */
export async function backupNow(runtime: MessagingRuntime): Promise<void> {
  const { accountId } = runtime;
  const { key } = await loadBackupSettings(accountId);
  const plain = utf8Encode(JSON.stringify({ v: 2, ...(await runtime.history()) }));
  const packed = packSealed(encrypt(fromHex(key), plain, context(accountId)));
  await backupApi.upload(utf8Encode(packed));
  const info = await backupApi.info().catch(() => null);
  await runtime.noteBackup({ at: info?.updatedAt, mine: true, opens: true });
}

/**
 * De quién es la copia del servidor. `mine`: este historial está en ella, y se puede renovar. Va con la
 * base local y no con el llavero: tras cerrar sesión la clave sigue ahí, pero los chats no, y subir
 * los de ahora perdería los de la copia (R8A-01). `opens`: la abre la clave de este móvil. Se mira una
 * vez por copia: si ha cambiado, la ha subido otro (ROB-36).
 */
export async function checkBackup(
  runtime: MessagingRuntime,
  info: BackupInfo,
): Promise<{ mine: boolean; opens: boolean }> {
  const { backup: known } = await runtime.preferences();
  if (known?.at === info.updatedAt) return known;
  const { key } = await loadBackupSettings(runtime.accountId);
  const plain = openBackup(await download(info), key, runtime.accountId);
  // Que otro móvil la renueve no la hace de este: eso solo lo hacen recuperarla o subirla (R9A-01).
  const mine = !!plain && (known ? known.mine : await isFrom(runtime, plain));
  const checked = { at: info.updatedAt, opens: !!plain, mine };
  // Mientras se miraba se ha podido hacer o recuperar otra a mano: vale lo que diga esa.
  const { backup: latest } = await runtime.preferences();
  if (latest && latest.at !== known?.at) return latest;
  await runtime.noteBackup(checked);
  return checked;
}

/** Al actualizar desde una versión que no lo apuntaba: es de aquí si casi todo lo que lleva está. */
async function isFrom(runtime: MessagingRuntime, plain: Uint8Array): Promise<boolean> {
  try {
    const { messages: copied } = readBackup(plain).history;
    const here = new Set((await runtime.history()).messages.map((m) => m.id));
    return copied.filter((m) => here.has(m.id)).length * 2 >= copied.length;
  } catch {
    return false;
  }
}

/** Copia automática diaria: si la última tiene más de un día, se hace otra. */
export async function backupIfDue(runtime: MessagingRuntime, now = Date.now()): Promise<void> {
  const { auto, restore } = await loadBackupSettings(runtime.accountId);
  if (restore) {
    await restoreBackup(runtime).catch(async (error: unknown) => {
      // Sin red se repite; una copia que no se abre no se va a abrir después.
      if (error instanceof ApiError) throw error;
      await update(runtime.accountId, { restore: false });
    });
    return;
  }
  if (!auto) return;
  const info = await backupApi.info();
  if (!info) {
    if (!(await runtime.preferences()).backup) return backupNow(runtime);
    // Había una y la han borrado desde otro móvil: aquí también deja de hacerse sola (R8A-06).
    await setAutoBackup(runtime.accountId, false);
    return runtime.noteBackup(undefined);
  }
  // La de otro móvil, o la de antes de cerrar sesión, no se pisa sola: se recupera o se sustituye a mano.
  if (!(await checkBackup(runtime, info)).mine) return;
  if (now - Date.parse(info.updatedAt) > DAY_MS) await backupNow(runtime);
}

/**
 * Recupera la copia con su código, o con la clave que ya tiene este móvil si no se da ninguno. Dice
 * cuántos mensajes trae y cuántas cosas no entiende esta versión: con alguna, la copia no pasa a ser
 * de este móvil, o la siguiente automática las perdería (R8A-07).
 */
export async function restoreBackup(
  runtime: MessagingRuntime,
  code?: string,
): Promise<{ restored: number; skipped: number }> {
  const { accountId } = runtime;
  const key =
    code === undefined ? (await loadBackupSettings(accountId)).key : parseRecoveryCode(code);
  if (!key) throw new WrongBackupCodeError();
  await initCrypto();
  const info = await backupApi.info();
  if (!info) throw new NoBackupError();
  const plain = openBackup(await download(info), key, accountId);
  if (!plain) throw new WrongBackupCodeError();
  const { history, skipped } = readBackup(plain);
  await runtime.restore(history);
  await update(accountId, {
    restore: false,
    ...(code === undefined ? {} : { key, codeSeen: true, codeElsewhere: true }),
  });
  await runtime.noteBackup({ at: info.updatedAt, mine: !skipped, opens: true });
  return { restored: history.messages.length, skipped };
}

/** La copia del servidor no es de este móvil: hacer otra la pisaría. */
export class ForeignBackupError extends Error {}

const linkContext = 'lumen.link.v1';

/** Clave que el navegador enseña en su QR para que el móvil le pase la de los chats (D-290). */
export async function newLinkKey(): Promise<string> {
  await initCrypto();
  return toHex(generateKey());
}

/** En el móvil: pone la copia al día y devuelve su clave, cifrada para el navegador que se une. */
export async function shareBackup(runtime: MessagingRuntime, linkKey: string): Promise<string> {
  const info = await backupApi.info();
  if (info && !(await checkBackup(runtime, info)).mine) throw new ForeignBackupError();
  await backupNow(runtime);
  const { key } = await loadBackupSettings(runtime.accountId);
  return packSealed(encrypt(fromHex(linkKey), utf8Encode(key), linkContext));
}

/** En el navegador: guarda esa clave; los chats se recuperan cuando arranque la mensajería. */
export async function adoptBackup(
  accountId: string,
  sealed: string,
  linkKey: string,
): Promise<void> {
  const key = utf8Decode(decrypt(fromHex(linkKey), unpackSealed(sealed), linkContext));
  await settingsOf(accountId).save({
    key,
    auto: keyLasts(),
    codeSeen: true,
    codeElsewhere: true,
    restore: true,
  });
}

/**
 * Al salir en un navegador, la clave de la copia se va con los chats: no hay llavero y el ordenador puede
 * ser de otro. Si nadie más la tiene se queda, porque sin ella la copia no se abriría nunca (D-291).
 */
export async function forgetBackupKey(accountId: string): Promise<void> {
  if (Platform.OS !== 'web') return;
  const settings = settingsOf(accountId);
  if ((await settings.load())?.codeElsewhere) await settings.clear();
}
