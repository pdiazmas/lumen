import type { ChatContent } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import type { MessagingClient } from '@lumen/messaging/client';
import type { MessagingRuntime, ModeRules } from '@/messaging/runtime';
import { FakeMessagingServer } from '@/testing/messaging';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

/** Privacidad del chat (auditoría, ronda 2): cada modo por separado y lo que se manda sin querer. */
const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
const [MARTA, LAIA, EVA] = [id(1), id(2), id(3)];
const PROFILES = [MARTA, LAIA, EVA].map((accountId, i) => ({
  accountId,
  username: `u${i}`,
  displayName: ['Marta', 'Laia', 'Eva'][i]!,
  verified: false,
}));
let server: FakeMessagingServer;
let marta: MessagingRuntime, laia: MessagingRuntime;
/** Con quién hay match. */
let matches: Set<string>;
/** Milisegundos que se mueve el reloj de los dos móviles. */
let shift = 0;
const now = () => new Date(Date.now() + shift);
const parted = jest.fn(async (_peerId: string) => undefined);
const dating: ModeRules = { allows: async (peerId) => matches.has(peerId), onPart: parted };
const texts = async (r: MessagingRuntime, peer: string, mode: 'social' | 'dating' = 'social') =>
  (await r.thread(mode, peer)).map((m) => (m.body.kind === 'text' ? m.body.text : m.body.kind));
const clientOf = (r: MessagingRuntime) => (r as unknown as { client: MessagingClient }).client;

beforeEach(async () => {
  shift = 0;
  server = new FakeMessagingServer();
  matches = new Set([MARTA, LAIA]);
  parted.mockClear();
  marta = await server.runtime(MARTA, PROFILES, { rules: { dating }, now });
  laia = await server.runtime(LAIA, PROFILES, { rules: { dating }, now });
});

test('lo aceptado, oculto y temporal en Citas no cambia Social con la misma persona (PRI2-02)', async () => {
  await marta.sendText(LAIA, 'dating', 'hola');
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, 'dating', true);
  await marta.setTimer(LAIA, 'dating', 86_400);
  expect(await marta.chat(LAIA, 'social')).toMatchObject({ hidden: false, timer: null });
  await laia.sendText(MARTA, 'social', 'hola por aquí');
  await marta.sync();
  expect(await marta.requests('social')).toHaveLength(1);
  expect(await marta.knows(LAIA, 'social')).toBe(false);
  expect((await marta.chat(LAIA, 'dating')).accepted).toBe(true);
});

test('un ajuste guardado antes de separar los modos vale en todos hasta que se cambia', async () => {
  const store = new MemoryMessagingStore();
  await store.saveChat({ peerId: EVA, timer: null, hidden: true, accepted: true });
  const runtime = await server.runtime(EVA, PROFILES, { store });
  expect(await runtime.isHidden(EVA, 'dating')).toBe(true);
  await runtime.setHidden(EVA, 'social', false);
  expect(await runtime.isHidden(EVA, 'social')).toBe(false);
  expect(await runtime.isHidden(EVA, 'dating')).toBe(true);
});

test('el borrador y lo pendiente de un modo no asoman en otro', async () => {
  await marta.saveDraft(LAIA, 'dating', 'secreto');
  expect(await marta.draft(LAIA, 'social')).toBe('');
  expect(await marta.draft(LAIA, 'dating')).toBe('secreto');
});

test('en una solicitud no se vota ni se contesta: diría que se ha leído (PRI2-04)', async () => {
  await laia.send(MARTA, 'social', {
    kind: 'poll',
    poll: { question: '¿Vienes?', options: ['Sí', 'No'], multiple: false },
  });
  await marta.sync();
  const [poll] = await marta.thread('social', LAIA);
  await expect(marta.vote(poll!, [0])).rejects.toThrow();
  await marta.accept(LAIA, 'social');
  await expect(marta.vote(poll!, [0])).resolves.toBeUndefined();
});

test('una solicitud oculta no asoma hasta escribir el código (PRI2-13)', async () => {
  await laia.sendText(MARTA, 'social', 'hola');
  await marta.sync();
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, 'social', true);
  expect(await marta.requests('social')).toEqual([]);
  await marta.reveal('1234');
  expect(await marta.requests('social')).toHaveLength(1);
});

test('la denuncia de un mensaje lo lleva siempre, recortado a lo que admite el servidor (PRI2-03)', async () => {
  for (const text of ['x'.repeat(5_000), 'uno', 'dos', 'tres', 'cuatro', 'cinco'])
    await laia.sendText(MARTA, 'social', text);
  await marta.sync();
  const [first] = await marta.thread('social', LAIA);
  const about = { peerId: LAIA, mode: 'social' as const, senderId: LAIA };
  const near = await marta.reportEvidence({ ...about, id: first!.id }, 5);
  expect(near.map((m) => m.text.length)).toEqual([4096, 3, 3, 4, 6]);
  const last = await marta.reportEvidence(about, 5);
  expect(last.map((m) => m.text)).toEqual(['uno', 'dos', 'tres', 'cuatro', 'cinco']);
});

test('denunciar o bloquear desde un chat de Citas deshace el match y lo borra (PRI2-09, PRI2-12)', async () => {
  await marta.sendText(LAIA, 'dating', 'hola');
  await marta.saveCall({
    id: uuidv7(),
    peerId: LAIA,
    mode: 'dating',
    video: false,
    direction: 'incoming',
    outcome: 'missed',
    startedAt: new Date().toISOString(),
  });
  expect(await marta.partWays(LAIA, 'social')).toBe(false);
  expect(await marta.partWays(LAIA, 'dating')).toBe(true);
  expect(parted).toHaveBeenCalledWith(LAIA);
  expect(await texts(marta, LAIA, 'dating')).toEqual([]);
  expect(await marta.callHistory('dating')).toEqual([]);
});

test('en Citas no hay grupos: ni se crean ni te meten en uno (PRI2-08)', async () => {
  await expect(marta.createGroup('dating', 'Cena', [LAIA])).rejects.toThrow();
  const eva = await server.runtime(EVA, PROFILES);
  matches.add(EVA);
  await eva.createGroup('dating', 'Cena', [MARTA]);
  await marta.sync();
  expect(await marta.requests('dating')).toEqual([]);
  expect(await marta.conversations('dating')).toEqual([]);
});

test('sin confirmaciones no se ven las de los demás, y la copia lo recuerda (PRI2-14)', async () => {
  await marta.sendText(LAIA, 'social', 'hola');
  await laia.accept(MARTA, 'social');
  await laia.sync();
  await laia.markRead('social', MARTA);
  await marta.sync();
  expect((await marta.thread('social', LAIA))[0]?.readAt).toBeDefined();
  await marta.setReadReceipts(false);
  expect((await marta.thread('social', LAIA))[0]?.readAt).toBeUndefined();
  const { readReceipts } = await marta.history();
  await laia.restore({ messages: [], groups: [], chats: [], readReceipts });
  expect((await laia.preferences()).readReceipts).toBe(false);
});

/** Un cliente modificado que dice, dentro del cifrado, que quien escribe es otra cuenta. */
const pretend = (r: MessagingRuntime, accountId: string): Pick<MessagingClient, 'send'> =>
  Object.assign(clientOf(r) as object, { accountId }) as unknown as MessagingClient;
const said = (text: string) =>
  ({
    v: 1,
    id: uuidv7(),
    sentAt: new Date().toISOString(),
    mode: 'social',
    kind: 'text',
    text,
  }) as ChatContent;

test('un sobre reenviado a otra persona no se abre como si fuera de quien lo reenvía (SEC2-08)', async () => {
  await marta.accept(LAIA, 'social');
  await laia.sendText(MARTA, 'social', 'mío');
  await pretend(laia, EVA).send(MARTA, said('de Eva'));
  await marta.sync();
  expect(await texts(marta, LAIA)).toEqual(['mío']);
});

test('un sobre «propio» de un móvil que no consta no se aplica, y se avisa (SEC2-06)', async () => {
  await pretend(laia, MARTA).send(MARTA, { ...said('escribe el servidor'), conversationWith: EVA });
  server.rewrite(MARTA, (e) => ({ ...e, senderId: MARTA, senderDeviceId: 9 }));
  await marta.sync();
  expect(await texts(marta, EVA)).toEqual([]);
  expect((await marta.preferences()).newDeviceOf).toEqual([MARTA]);
});

test('dos cambios de plazo que se cruzan dejan el último en los dos móviles (GRP2-14)', async () => {
  await marta.sendText(LAIA, 'social', 'hola');
  await laia.sync();
  await laia.accept(MARTA, 'social');
  // En el pasado: una hora futura se recorta a la del servidor, y las dos podrían quedar iguales.
  shift = -2_000;
  await marta.setTimer(LAIA, 'social', 86_400);
  shift = -1_000;
  await laia.setTimer(MARTA, 'social', 604_800);
  shift = 0;
  await marta.sync();
  await laia.sync();
  expect((await marta.chat(LAIA, 'social')).timer).toBe(604_800);
  expect((await laia.chat(MARTA, 'social')).timer).toBe(604_800);
});
