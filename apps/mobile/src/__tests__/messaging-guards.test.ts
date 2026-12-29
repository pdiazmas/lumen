import { ChatContentSchema, type GroupState } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { createNodeOlmEngine } from '@lumen/crypto/olm';
import { ApiError } from '@/api/client';
import { joined } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { CallManager } from '@/calls/manager';
import { FakeCallServer } from '@/testing/calls';
import { MemoryMessagingStore } from '@/messaging/memoryStore';
import { FakeMessagingServer, TRIO } from '@/testing/messaging';

/**
 * Reglas del chat que ninguna prueba defendía: se rompieron a propósito una a una y nadie se quejó
 * (auditoría, ronda 7).
 */
const [MARTA, LAIA, JORDI] = TRIO.map((p) => p.accountId) as [string, string, string];
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
let server: FakeMessagingServer,
  store: MemoryMessagingStore,
  marta: MessagingRuntime,
  laia: MessagingRuntime,
  jordi: MessagingRuntime;
let people: typeof TRIO;
beforeEach(async () => {
  people = [...TRIO];
  server = new FakeMessagingServer();
  store = new MemoryMessagingStore();
  marta = await server.runtime(MARTA, people, { store });
  laia = await server.runtime(LAIA, TRIO);
  jordi = await server.runtime(JORDI, TRIO);
  for (const x of [LAIA, JORDI]) await marta.accept(x, 'social');
  await laia.accept(MARTA, 'social');
  await jordi.accept(MARTA, 'social');
});
const forge = (
  r: MessagingRuntime,
  to: string[],
  body: object,
  sentAt = new Date().toISOString(),
) =>
  r['client'].sendToMany(
    to,
    ChatContentSchema.parse({ v: 1, id: uuidv7(), sentAt, mode: 'social', ...body }),
  );
const stateOf = async (r: MessagingRuntime, g: string): Promise<GroupState> => {
  const { id: i, name, revision, members, settings, labels } = (await r.group(g))!;
  return { id: i, name, revision, members, settings, labels };
};

test('una reacción que llega por otro chat no toca el mensaje', async () => {
  await laia.sendText(MARTA, 'social', 'de Laia');
  await marta.sync();
  const [t] = await marta.thread('social', LAIA);
  await forge(jordi, [MARTA], { kind: 'reaction', targetId: t!.id, emoji: '👍' });
  await marta.sync();
  expect((await marta.thread('social', LAIA))[0]!.reactions).toEqual({});
});

test('si guardar un mensaje falla una vez, llega en la siguiente descarga', async () => {
  await laia.sendText(MARTA, 'social', 'importante');
  const real = store.saveMessages.bind(store);
  store.saveMessages = async () => {
    throw new Error('disk full');
  };
  await marta.sync().catch(() => undefined);
  store.saveMessages = real;
  await marta.sync();
  expect(await marta.thread('social', LAIA)).toHaveLength(1);
});

test('un cambio de grupo con fecha futura no se aplica', async () => {
  const g = await laia.createGroup('social', 'Piso', [MARTA]);
  await marta.sync();
  await marta.accept(g, 'social');
  const at = new Date(Date.now() + 30 * 864e5).toISOString();
  await forge(laia, [MARTA], {
    kind: 'group',
    groupId: g,
    group: { ...(await stateOf(laia, g)), name: 'Futuro' },
    stamps: { name: { at, id: uuidv7(), by: LAIA } },
  });
  await marta.sync();
  expect((await marta.group(g))!.name).toBe('Piso');
});

test('borrar el chat borra también lo que esperaba a otro mensaje', async () => {
  await laia.sendText(MARTA, 'social', 'x');
  await marta.sync();
  await forge(laia, [MARTA], { kind: 'edit', targetId: uuidv7(), text: 'secreto' });
  await marta.sync();
  expect(await store.allHeld()).toHaveLength(1);
  await marta.forget('social', LAIA);
  expect(await store.allHeld()).toEqual([]);
});

test('un chat oculto no sale en la descarga de datos ni en Llamadas', async () => {
  await laia.sendText(MARTA, 'social', 'oculto');
  await marta.sync();
  await marta.saveCall({
    id: uuidv7(),
    peerId: LAIA,
    mode: 'social',
    video: false,
    direction: 'incoming',
    outcome: 'missed',
    startedAt: new Date().toISOString(),
  });
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, 'social', true);
  expect(await marta.allMessages()).toEqual([]);
  expect(await marta.callHistory('social')).toEqual([]);
  await marta.reveal('1234');
  expect(await marta.allMessages()).toHaveLength(1);
});

test('apagar las confirmaciones sin conexión tira las que esperaban', async () => {
  await laia.sendText(MARTA, 'social', 'x');
  await marta.sync();
  server.offline = true;
  await marta.markRead('social', LAIA);
  expect((await store.listOutgoing()).map((o) => o.content.kind)).toEqual(['read']);
  await marta.setReadReceipts(false);
  server.offline = false;
  await marta.flushPending();
  await laia.sync();
  expect((await laia.thread('social', MARTA))[0]!.readAt).toBeUndefined();
});

test('un archivo descartado mientras sube no se queda en la bandeja', async () => {
  server.localFiles.set('f:1', new Uint8Array([1]));
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const files = marta['deps'].files;
  const up = files.upload;
  files.upload = async (u) => {
    await gate;
    return up(u);
  };
  const sending = marta.sendFile(LAIA, 'social', {
    uri: 'f:1',
    type: 'image',
    mime: 'image/jpeg',
    width: 1,
    height: 1,
  } as never);
  await tick();
  await marta.discardPending((await marta.pendingIn(LAIA, 'social'))[0]!.message.id);
  open();
  await sending;
  await marta.flushPending();
  expect(await store.listOutgoing()).toEqual([]);
});

test('un miembro no cambia el plazo de los mensajes del grupo', async () => {
  const g = await marta.createGroup('social', 'Piso', [LAIA]);
  await laia.sync();
  await forge(laia, [MARTA], { kind: 'timer', groupId: g, seconds: 86400 });
  await marta.sync();
  expect((await marta.chat(g, 'social')).timer).toBeNull();
});

test('un mensaje descartado mientras falla la red no vuelve', async () => {
  let fail!: () => void;
  const gate = new Promise<void>((r) => (fail = r));
  const api = marta['client']['api'];
  const real = api.devices;
  api.devices = async () => {
    await gate;
    throw new ApiError('NETWORK', 'x');
  };
  const sending = marta.sendText(LAIA, 'social', 'NO');
  await tick();
  await marta.discardPending((await marta.pendingIn(LAIA, 'social'))[0]!.message.id);
  fail();
  await sending.catch(() => undefined);
  await tick();
  api.devices = real;
  expect(await store.listOutgoing()).toEqual([]);
});

test('«No enviado» queda guardado: sigue al volver a abrir la app', async () => {
  server.refuses.add(LAIA);
  await marta.sendText(LAIA, 'social', 'x').catch(() => undefined);
  expect((await store.listOutgoing())[0]).toMatchObject({ failed: true });
});

test('el nombre de una cuenta que ya no existe se borra del móvil', async () => {
  let ms = Date.now();
  const st = new MemoryMessagingStore();
  const list = [...TRIO];
  const r = await server.runtime(MARTA, list, { store: st, device: 2, now: () => new Date(ms) });
  await r.profile(LAIA);
  expect(await st.listPeople()).toHaveLength(1);
  list.splice(1, 1);
  ms += 25 * 3600_000;
  await r.profile(LAIA);
  await tick();
  expect(await st.listPeople()).toEqual([]);
});

test('al entrar en un grupo solo vale la etiqueta de quien manda su estado', () => {
  const group = {
    id: 'g',
    name: 'G',
    revision: 1,
    settings: {},
    members: [
      { accountId: MARTA, role: 'member' },
      { accountId: LAIA, role: 'admin' },
    ],
    labels: { [MARTA]: 'falsa', [LAIA]: 'mía' },
  };
  expect(joined(group as never, LAIA, 'social').labels).toEqual({ [LAIA]: 'mía' });
});
const probe = (media: FakeCallServer, log: boolean[]) => ({
  ...media.engine,
  connect: async (o: never) => {
    const inner = await media.engine.connect(o);
    log.push((o as { wants: () => { microphone: boolean } }).wants().microphone);
    return { ...inner, setMicrophone: async (on: boolean) => void log.push(on) };
  },
});

test('el micrófono no se abre mientras se espera a que te admitan', async () => {
  const media = new FakeCallServer();
  const log: boolean[] = [];
  const host = new CallManager({ runtime: marta, api: media.api(MARTA), engine: media.engine });
  const guest = new CallManager({
    runtime: jordi,
    api: media.api(JORDI),
    engine: probe(media, log),
  });
  const room = await host.createLink('social');
  await host.joinLink(room, 'social', MARTA);
  await guest.joinLink(room, 'social', MARTA);
  expect(log).toEqual([false, false]);
  await host.admit(JORDI);
  await jordi.sync();
  await tick();
  expect(log.at(-1)).toBe(true);
  await guest.dispose();
  await host.dispose();
});

test('un contacto no puede hacer pasar su mensaje por una copia propia', async () => {
  await forge(laia, [MARTA], { kind: 'text', text: 'x', conversationWith: JORDI });
  await marta.sync();
  expect(await marta.thread('social', LAIA)).toEqual([]);
  expect(await marta.thread('social', JORDI)).toEqual([]);
});

test('solo se acepta la identidad que se ha enseñado, y repetir no la cuela', async () => {
  await marta.sendText(LAIA, 'social', 'a');
  await laia.sync();
  await server.runtime(LAIA, TRIO, {
    engine: createNodeOlmEngine(),
    store: new MemoryMessagingStore(),
  });
  await marta.sendText(LAIA, 'social', 'b').catch(() => undefined);
  expect(marta.identityChanges.has(LAIA)).toBe(true);
  await marta.safetyNumber(LAIA);
  await server.runtime(LAIA, TRIO, {
    engine: createNodeOlmEngine(),
    store: new MemoryMessagingStore(),
  });
  for (let tries = 0; tries < 2; tries++)
    await expect(marta.acceptIdentity(LAIA)).rejects.toMatchObject({ code: 'UNTRUSTED_IDENTITY' });
  expect(marta.identityChanges.has(LAIA)).toBe(true);
});
