import { decrypt, encrypt, packSealed, unpackSealed } from '@lumen/crypto';
import { utf8Decode, utf8Encode } from '@lumen/messaging/client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { ApiError } from '@/api/client';
import { backupApi } from '@/messaging/api';
import {
  adoptBackup,
  backupIfDue,
  backupNotice,
  backupNow,
  checkBackup,
  ForeignBackupError,
  forgetBackupKey,
  loadBackupSettings,
  markBackupCodeSeen,
  newLinkKey,
  NewerBackupError,
  removeBackup,
  restoreBackup,
  shareBackup,
} from '@/messaging/backup';
import type { MessagingRuntime } from '@/messaging/runtime';
import { FakeMessagingServer, TRIO } from '@/testing/messaging';

/** Que la copia de los chats no se pierda nunca sola (auditoría, ronda 8). */
const [MARTA, LAIA] = TRIO.map((p) => p.accountId) as [string, string];
const DAY_MS = 86_400_000;
const KEYCHAIN = `lumen.messaging.backup.${MARTA}`;
let server: FakeMessagingServer;
let marta: MessagingRuntime, laia: MessagingRuntime;
let stored: { bytes: Uint8Array; updatedAt: string } | null;
let uploads: number;

beforeEach(async () => {
  stored = null;
  uploads = 0;
  await SecureStore.deleteItemAsync(KEYCHAIN);
  jest
    .spyOn(backupApi, 'info')
    .mockImplementation(
      async () => stored && { updatedAt: stored.updatedAt, size: stored.bytes.length },
    );
  jest.spyOn(backupApi, 'upload').mockImplementation(async (bytes) => {
    uploads++;
    stored = { bytes, updatedAt: new Date(Date.now() + uploads).toISOString() };
    return new Uint8Array();
  });
  jest.spyOn(backupApi, 'download').mockImplementation(async () => stored!.bytes);
  jest.spyOn(backupApi, 'remove').mockImplementation(async () => void (stored = null) as never);
  server = new FakeMessagingServer();
  marta = await server.runtime(MARTA, TRIO);
  laia = await server.runtime(LAIA, TRIO);
  await marta.accept(LAIA, 'social');
  for (const text of ['uno', 'dos', 'tres']) await laia.sendText(MARTA, 'social', text);
  await marta.sync();
  await backupNow(marta);
});
afterEach(() => jest.restoreAllMocks());

const inTwoDays = (r: MessagingRuntime) => backupIfDue(r, Date.now() + 2 * DAY_MS);
const context = `lumen.backup.v1:${MARTA}`;
/** Lo que hay dentro de la copia, y cómo cambiarlo como lo escribiría otra versión de la app. */
async function inside(change?: (copy: Record<string, unknown[]>) => unknown) {
  const key = Uint8Array.from(Buffer.from((await loadBackupSettings(MARTA)).key, 'hex'));
  const plain = decrypt(key, unpackSealed(utf8Decode(stored!.bytes)), context);
  const copy = JSON.parse(utf8Decode(plain)) as Record<string, unknown[]>;
  if (change) {
    const next = utf8Encode(JSON.stringify(change(copy)));
    stored!.bytes = utf8Encode(packSealed(encrypt(key, next, context)));
    stored!.updatedAt = new Date(Date.now() - 1000).toISOString();
  }
  return copy.messages!;
}

test('tras cerrar sesión y volver, la automática no pisa la copia, y se recupera con un toque (R8A-01)', async () => {
  // Salir borra la base; la clave sigue en el llavero.
  const back = await server.runtime(MARTA, TRIO);
  await laia.acceptIdentity(MARTA).catch(() => undefined);
  await inTwoDays(back);
  expect(await inside()).toHaveLength(3);
  expect(await backupNotice(back)).toBe('restore');
  expect(await checkBackup(back, (await backupApi.info())!)).toMatchObject({
    mine: false,
    opens: true,
  });
  expect(await restoreBackup(back)).toEqual({ restored: 3, skipped: 0 });
  // Recuperada, vuelve a hacerse sola, con todo.
  await inTwoDays(back);
  expect(uploads).toBe(2);
  expect(await inside()).toHaveLength(3);
});

test('una app que se actualiza sigue renovando su copia, sin nada apuntado de antes', async () => {
  await marta.noteBackup(undefined);
  await inTwoDays(marta);
  expect(uploads).toBe(2);
});

test('con la copia de otro móvil se avisa en la bandeja de que no se hace ninguna (R8A-02)', async () => {
  await SecureStore.deleteItemAsync(KEYCHAIN);
  const other = await server.runtime(MARTA, TRIO);
  await inTwoDays(other);
  expect(uploads).toBe(1);
  expect(await backupNotice(other)).toBe('restore');
});

test('si borrar la copia falla, la automática sigue encendida (R8A-05)', async () => {
  jest.spyOn(backupApi, 'remove').mockRejectedValueOnce(new Error('CONFIRMATION_REQUIRED'));
  await expect(removeBackup(marta)).rejects.toThrow();
  expect((await loadBackupSettings(MARTA)).auto).toBe(true);
});

test('la copia borrada desde otro móvil no vuelve a subirse sola (R8A-06)', async () => {
  stored = null;
  await inTwoDays(marta);
  expect(stored).toBeNull();
  expect((await loadBackupSettings(MARTA)).auto).toBe(false);
});

test('una copia de una versión más nueva no es un código equivocado (R8A-07)', async () => {
  await inside((copy) => ({ ...copy, algoNuevo: 1 }));
  await expect(restoreBackup(marta)).rejects.toBeInstanceOf(NewerBackupError);
});

test('lo que esta versión no entiende se dice, y la copia no se pisa con lo que falta (R8A-07)', async () => {
  await inside((copy) => ({
    ...copy,
    messages: copy.messages!.map((m, i) => (i ? { ...(m as object), nuevo: true } : m)),
  }));
  const fresh = await server.runtime(MARTA, TRIO);
  expect(await restoreBackup(fresh)).toEqual({ restored: 1, skipped: 2 });
  await inTwoDays(fresh);
  expect(uploads).toBe(1);
});

test('una copia que llega cortada es un fallo de red, y no apaga nada (R8A-08)', async () => {
  stored!.updatedAt = new Date(Date.now() - 1000).toISOString();
  jest.spyOn(backupApi, 'download').mockResolvedValueOnce(stored!.bytes.slice(0, -40));
  await expect(restoreBackup(marta)).rejects.toMatchObject({ code: 'NETWORK' });
  jest.spyOn(backupApi, 'download').mockResolvedValueOnce(stored!.bytes.slice(0, -40));
  await expect(inTwoDays(marta)).rejects.toMatchObject({ code: 'NETWORK' });
  await inTwoDays(marta);
  expect(uploads).toBe(2);
});

test('recuperarla en el mismo móvil no deshace lo cambiado después (R8A-09)', async () => {
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, 'social', true);
  await marta.setReadReceipts(false);
  await backupNow(marta);
  await marta.setHidden(LAIA, 'social', false);
  await marta.setReadReceipts(true);
  await restoreBackup(marta);
  expect((await marta.chat(LAIA, 'social')).hidden).toBe(false);
  expect((await marta.preferences()).readReceipts).toBe(true);
});

test('«Descargar mis datos» no lleva los temporales (R8A-10)', async () => {
  await marta.setTimer(LAIA, 'social', 86_400);
  await marta.sendText(LAIA, 'social', 'temporal');
  expect((await marta.allMessages()).map((m) => m.body)).not.toContainEqual({
    kind: 'text',
    text: 'temporal',
  });
});

test('que otro móvil renueve la copia no la hace de este, aunque compartan mensajes (R9A-01)', async () => {
  const back = await server.runtime(MARTA, TRIO);
  await backupIfDue(back);
  const [first] = (await marta.history()).messages;
  await back.restore({ messages: [first!], groups: [], chats: [] });
  // La misma, subida otra vez por el móvil que la hace.
  await inside((copy) => copy);
  await inTwoDays(back);
  expect(uploads).toBe(1);
  expect(await inside()).toHaveLength(3);
});

test('el móvil pasa los chats al navegador que deja entrar, que los recupera al arrancar (D-290)', async () => {
  const linkKey = await newLinkKey();
  await laia.sendText(MARTA, 'social', 'cuatro');
  await marta.sync();
  const sealed = await shareBackup(marta, linkKey);
  const { key } = await loadBackupSettings(MARTA);
  expect(sealed).not.toContain(key);

  // En el navegador no hay nada de esa cuenta, y sin la clave del QR no se abre.
  await SecureStore.deleteItemAsync(KEYCHAIN);
  await expect(adoptBackup(MARTA, sealed, await newLinkKey())).rejects.toThrow();
  await adoptBackup(MARTA, sealed, linkKey);
  const browser = await server.runtime(MARTA, TRIO);
  await backupIfDue(browser);
  expect((await browser.history()).messages).toHaveLength(4);
  expect(await loadBackupSettings(MARTA)).toMatchObject({ key, restore: false });
});

test('sin conexión se vuelve a intentar; una copia que ya no se abre se deja', async () => {
  const linkKey = await newLinkKey();
  await adoptBackup(MARTA, await shareBackup(marta, linkKey), linkKey);
  const browser = await server.runtime(MARTA, TRIO);
  jest.mocked(backupApi.info).mockRejectedValueOnce(new ApiError('NETWORK', ''));
  await expect(backupIfDue(browser)).rejects.toThrow();
  expect((await loadBackupSettings(MARTA)).restore).toBe(true);
  stored = null;
  await backupIfDue(browser);
  expect((await loadBackupSettings(MARTA)).restore).toBe(false);
});

test('la copia de otro móvil no se pisa para pasar los chats', async () => {
  const other = await server.runtime(MARTA, TRIO);
  await expect(shareBackup(other, await newLinkKey())).rejects.toThrow(ForeignBackupError);
  expect(uploads).toBe(1);
});

test('al salir en un navegador se va la clave de la copia, si la persona ya la tiene (D-291)', async () => {
  await forgetBackupKey(MARTA);
  expect(await SecureStore.getItemAsync(KEYCHAIN)).not.toBeNull();
  jest.replaceProperty(Platform, 'OS', 'web');
  await markBackupCodeSeen(marta);
  await forgetBackupKey(MARTA);
  expect(await SecureStore.getItemAsync(KEYCHAIN)).not.toBeNull();
  await markBackupCodeSeen(marta, true);
  await forgetBackupKey(MARTA);
  expect(await SecureStore.getItemAsync(KEYCHAIN)).toBeNull();
});
