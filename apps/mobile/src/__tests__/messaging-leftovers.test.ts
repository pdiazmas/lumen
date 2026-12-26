import type { ChatBody, ChatContent, ModeKey } from '@lumen/contracts';
import type { MessagingClient } from '@lumen/messaging/client';
import type { MessagingRuntime } from '@/messaging/runtime';
import { MemoryMessagingStore } from '@/messaging/store';
import { FakeMessagingServer } from '@/testing/messaging';

/** Lo que tiene que desaparecer del móvil aunque no se vea en ninguna pantalla (auditoría, ronda 6). */
const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
const [MARTA, LAIA, JORDI] = [id(1), id(2), id(3)];
const PROFILES = [MARTA, LAIA, JORDI].map((accountId, i) => ({
  accountId,
  username: ['marta', 'laia', 'jordi'][i]!,
  displayName: ['Marta', 'Laia', 'Jordi'][i]!,
  verified: false,
}));
const DAY_S = 86_400;
let server: FakeMessagingServer;
let store: MemoryMessagingStore;
let marta: MessagingRuntime, laia: MessagingRuntime, jordi: MessagingRuntime;
let skew = 0;
const now = () => new Date(Date.now() + skew);
const days = (n: number) => void (skew = n * DAY_S * 1000);
const settle = () => new Promise((r) => setTimeout(r, 50));
const waitingTexts = async () =>
  (await store.listOutgoing()).map(({ content }) =>
    content.kind === 'text' ? content.text : content.kind,
  );
const names = async () => (await store.listPeople()).map((p) => p.profile.username).sort();

beforeEach(async () => {
  skew = 0;
  store = new MemoryMessagingStore();
  server = new FakeMessagingServer();
  server.now = now;
  marta = await server.runtime(MARTA, PROFILES, { store, now });
  laia = await server.runtime(LAIA, PROFILES, { now });
  jordi = await server.runtime(JORDI, PROFILES, { now });
  await marta.accept(LAIA, 'social');
  await laia.accept(MARTA, 'social');
});

/** Un grupo en el que Jordi ha cambiado de móvil: lo que se escriba le espera hasta aceptarle. */
const groupWaitingForJordi = async () => {
  const group = await marta.createGroup('social', 'Piso', [LAIA, JORDI]);
  await marta.setTimer(group, 'social', DAY_S);
  jordi = await server.runtime(JORDI, PROFILES, { now });
  await marta.sendText(group, 'social', 'secreto').catch(() => undefined);
  await settle();
  expect(await waitingTexts()).toContain('secreto');
  return group;
};

test('un temporal caducado no sale después para quien aún no estaba aceptado (R6B-01)', async () => {
  await groupWaitingForJordi();
  days(2);
  await marta.purgeExpired();
  expect(await waitingTexts()).not.toContain('secreto');
});

test('lo eliminado para todos tampoco (R6B-01)', async () => {
  const group = await groupWaitingForJordi();
  await marta.remove((await marta.thread('social', group)).at(-1)!).catch(() => undefined);
  await settle();
  expect(await waitingTexts()).toEqual(['delete']);
});

test('lo de un grupo desconocido caduca o se borra al mes (R6B-08)', async () => {
  const group = await laia.createGroup('social', 'Otro', [JORDI]);
  const inner = laia as unknown as {
    client: MessagingClient;
    envelope: (body: ChatBody, mode: ModeKey, groupId?: string) => ChatContent;
  };
  const say = (body: ChatBody) =>
    inner.client.sendToMany([MARTA], inner.envelope(body, 'social', group));
  await say({ kind: 'text', text: 'temporal', expiresIn: DAY_S });
  await say({ kind: 'text', text: 'normal' });
  await marta.sync();
  expect(await store.listHeld(group)).toHaveLength(2);
  days(2);
  await marta.purgeExpired();
  expect((await store.listHeld(group)).map((h) => h.content)).toMatchObject([{ text: 'normal' }]);
  days(31);
  await marta.purgeExpired();
  expect(await store.listHeld(group)).toEqual([]);
});

test('al borrar un chat no queda con quién era, tampoco si una pantalla vuelve a preguntar (R6B-04)', async () => {
  const group = await laia.createGroup('social', 'Piso', [MARTA, JORDI]);
  await laia.sendText(group, 'social', 'hola');
  await laia.sendText(MARTA, 'social', 'hola');
  await marta.sync();
  for (const who of [LAIA, JORDI]) await marta.profile(who);
  expect(await names()).toEqual(['jordi', 'laia']);
  await marta.forget('social', group);
  // Con Laia se sigue hablando a solas.
  expect(await names()).toEqual(['laia']);
  await marta.forget('social', LAIA);
  expect((await marta.profile(LAIA)).username).toBe('laia');
  expect(await names()).toEqual([]);
});

test('cambiar el plazo en una solicitud no dice que se ha abierto (R6B-05)', async () => {
  await jordi.sendText(MARTA, 'social', 'hola');
  await marta.sync();
  await expect(marta.setTimer(JORDI, 'social', DAY_S)).rejects.toThrow('solicitud');
  await marta.accept(JORDI, 'social');
  await marta.setTimer(JORDI, 'social', DAY_S);
  expect((await marta.chat(JORDI, 'social')).timer).toBe(DAY_S);
});

test('quien envía algo de una sola vez no se queda una copia (R6B-06)', async () => {
  const files = server.files();
  const adopt = jest.spyOn(files, 'adopt');
  const release = jest.spyOn(files, 'release');
  (marta as unknown as { deps: { files: typeof files } }).deps.files = files;
  const photo = { uri: 'file:///f.jpg', type: 'image' as const, mime: 'image/jpeg' };
  server.localFiles.set(photo.uri, new Uint8Array([1, 2, 3]));
  await marta.sendFile(LAIA, 'social', photo, { viewOnce: true });
  expect(adopt).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledWith(photo.uri);
  server.localFiles.set(photo.uri, new Uint8Array([1, 2, 3]));
  await marta.sendFile(LAIA, 'social', photo);
  expect(adopt).toHaveBeenCalledTimes(1);
});

test('la transcripción de una nota ya eliminada no se guarda', async () => {
  server.localFiles.set('file:///v.m4a', new Uint8Array([1, 2, 3]));
  await laia.sendFile(MARTA, 'social', {
    uri: 'file:///v.m4a',
    type: 'voice',
    mime: 'audio/mp4',
    durationMs: 1000,
  });
  await marta.sync();
  const note = (await marta.thread('social', LAIA)).at(-1)!;
  await laia.remove((await laia.thread('social', MARTA)).at(-1)!);
  await marta.sync();
  await marta.saveTranscript(note, 'lo que decía');
  expect((await marta.message(note.id))?.transcript).toBeUndefined();
});
