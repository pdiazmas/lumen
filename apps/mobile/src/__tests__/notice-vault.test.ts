import type { IncomingEnvelope } from '@lumen/contracts';
import { encrypt, generateKey, initCrypto, joinSealed } from '@lumen/crypto';
import { wasmOlmCall } from '@lumen/crypto/olm';
import { toBase64, utf8Encode } from '@lumen/messaging/client';
import { MemoryMessagingStore } from '@/messaging/memoryStore';
import { noticeVault } from '@/messaging/noticeVault';
import type { MessagingRuntime } from '@/messaging/runtime';
import { L, M, net, phone, PROFILES, restart, settle } from '@/testing/phones';

/** La app cerrada: el aviso se abre con la copia que dejó, como en la extensión del iPhone (D-299). */
let store: MemoryMessagingStore;
let marta: MessagingRuntime, laia: MessagingRuntime;
let key: Uint8Array;

/** Lo que manda el servidor (`push-notices.ts`) y lo que saca de ahí el núcleo (`notice.rs`). */
async function notice({ senderId, senderDeviceId, type, body }: IncomingEnvelope) {
  const envelope = { from: senderId, device: senderDeviceId, type, body };
  const sealed = encrypt(key, utf8Encode(JSON.stringify(envelope)), 'lumen-notice');
  const vault = await noticeVault(marta, store);
  const input = { key: toBase64(key), sealed: toBase64(joinSealed(sealed)), vault };
  return JSON.parse(await wasmOlmCall()('notice.open', JSON.stringify(input))) as unknown;
}
const last = async () => (await net.server.api(M).inbox()).envelopes.at(-1)!;

beforeEach(async () => {
  await initCrypto();
  key = generateKey();
  restart();
  store = new MemoryMessagingStore();
  marta = await net.server.runtime(M, PROFILES, { store });
  laia = await phone(L);
  await marta.accept(L, 'social');
  await laia.sendText(M, 'social', 'hola');
  await settle(marta, laia);
  // Al abrir la bandeja se piden los nombres.
  await marta.profile(L);
});

test('dice quién escribe y qué, y la app recibe después el mensaje igual', async () => {
  await laia.sendText(M, 'social', '¿Cenamos?');
  await laia.sendText(M, 'social', 'A las nueve');
  const expected = { title: 'P1', body: 'A las nueve', href: `/mensajes/${L}?modo=social` };
  expect(await notice(await last())).toEqual(expected);
  await marta.sync();
  const read = (await marta.thread('social', L)).map((m) => m.body);
  expect(read).toMatchObject([{ text: 'hola' }, { text: '¿Cenamos?' }, { text: 'A las nueve' }]);
});

test('en un grupo dice cuál y quién', async () => {
  const group = await marta.createGroup('social', 'Piso', [L]);
  await settle(marta, laia);
  await laia.sendText(group, 'social', 'falta leche');
  expect(await notice(await last())).toEqual({
    title: 'Piso',
    body: 'P1: falta leche',
    href: `/mensajes/${group}?modo=social`,
  });
});

test('un chat oculto o de Citas no sale en la copia, ni aunque se esté viendo', async () => {
  await laia.sendText(M, 'dating', 'hola');
  await marta.sync();
  await marta.accept(L, 'dating');
  expect(Object.keys((await noticeVault(marta, store)).chats)).toEqual([`social:${L}`]);
  await marta.setSecretCode('1234');
  await marta.setHidden(L, 'social', true);
  await marta.reveal('1234');
  expect(await noticeVault(marta, store)).toMatchObject({ chats: {}, sessions: {} });
  await laia.sendText(M, 'social', 'secreto');
  await expect(notice(await last())).rejects.toBeTruthy();
});

test('una solicitud no dice de quién es', async () => {
  await marta.decline(L, 'social');
  await laia.sendText(M, 'social', 'hola otra vez');
  await marta.sync();
  expect(await noticeVault(marta, store)).toMatchObject({ chats: {}, sessions: {} });
});
