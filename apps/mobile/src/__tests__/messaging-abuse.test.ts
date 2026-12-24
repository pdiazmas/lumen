import { uuidv7 } from '@lumen/crypto';
import type { ChatContent, ModeKey } from '@lumen/contracts';
import type { MessagingClient } from '@lumen/messaging/client';
import { createNodeOlmEngine } from '@lumen/crypto/olm';
import { CallManager } from '@/calls/manager';
import { DEFAULT_GROUP_SETTINGS } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { MemoryMessagingStore } from '@/messaging/store';
import { FakeCallServer } from '@/testing/calls';
import { FakeMessagingServer } from '@/testing/messaging';

/** Clientes modificados (SEC-01 a SEC-17): mandan por el canal cifrado lo que la app nunca mandaría. */
const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
const MARTA = id(1),
  LAIA = id(2),
  EVA = id(3),
  PAU = id(4);
const PROFILES = [MARTA, LAIA, EVA, PAU].map((accountId, i) => ({
  accountId,
  username: `u${i}`,
  displayName: ['Marta', 'Laia', 'Eva', 'Pau'][i]!,
  verified: false,
}));
let server: FakeMessagingServer;
let marta: MessagingRuntime, laia: MessagingRuntime, eva: MessagingRuntime;
let store: MemoryMessagingStore;
/** Cliente modificado: manda el contenido que quiera por el canal cifrado. */
const raw = (from: MessagingRuntime, to: string, body: object, head: object = {}) =>
  (from as unknown as { client: MessagingClient }).client.send(to, {
    v: 1,
    id: uuidv7(),
    sentAt: new Date().toISOString(),
    mode: 'social',
    ...body,
    ...head,
  } as ChatContent);
const texts = async (r: MessagingRuntime, peer: string, mode: ModeKey = 'social') =>
  (await r.thread(mode, peer)).map((m) => (m.body.kind === 'text' ? m.body.text : m.body.kind));
const groupState = (gid: string, admin: string, members: string[], extra: object = {}) => ({
  id: gid,
  name: 'Laia',
  revision: 0,
  members: [
    { accountId: admin, role: 'admin' },
    ...members.map((accountId) => ({ accountId, role: 'member' })),
  ],
  settings: DEFAULT_GROUP_SETTINGS,
  labels: {},
  ...extra,
});

beforeEach(async () => {
  server = new FakeMessagingServer();
  store = new MemoryMessagingStore();
  marta = await server.runtime(MARTA, PROFILES, { store });
  laia = await server.runtime(LAIA, PROFILES);
  eva = await server.runtime(EVA, PROFILES);
  await marta.sendText(LAIA, 'social', 'hola Laia');
  await laia.accept(MARTA);
  await laia.sync();
  await laia.sendText(MARTA, 'social', 'hola Marta');
  await marta.sync();
});

test('un groupLabel sin grupo de una desconocida no bloquea la recepción', async () => {
  await raw(eva, MARTA, { kind: 'groupLabel', label: 'x' });
  await laia.sendText(MARTA, 'social', 'urgente');
  const errors: string[] = [];
  for (let i = 0; i < 3; i++) await marta.sync().catch((e) => errors.push(String(e)));
  // y tras reabrir la app con la misma base
  const again = await server.runtime(MARTA, PROFILES, {
    store,
    engine: createNodeOlmEngine(),
    sync: false,
  });
  await again.sync().catch((e) => errors.push('reabierta: ' + String(e)));

  expect(await texts(again, LAIA)).toContain('urgente');
});

test('groupLeave sin grupo', async () => {
  await raw(eva, MARTA, { kind: 'groupLeave' });
  await expect(marta.sync()).resolves.toBeUndefined();
});

test('un grupo con el id de una cuenta no secuestra su chat', async () => {
  await raw(
    eva,
    MARTA,
    { kind: 'group', group: groupState(LAIA, EVA, [MARTA]) },
    { groupId: LAIA },
  );
  await marta.sync();
  await marta.sendText(LAIA, 'social', 'mi PIN es 1234');
  await eva.sync();
  await laia.sync();

  expect(await texts(laia, MARTA)).toContain('mi PIN es 1234');
});

test('una desconocida no hace sonar el móvil con un grupo de dos', async () => {
  const calls = new CallManager({
    runtime: marta,
    api: new FakeCallServer().api(MARTA),
    engine: new FakeCallServer().engine,
  });
  const gid = await eva.createGroup('social', 'LUMEN Seguridad', [MARTA]);
  await eva.send(gid, 'social', {
    kind: 'call',
    callId: uuidv7(),
    action: 'invite',
    video: false,
    key: Buffer.alloc(32).toString('base64'),
  });
  await marta.sync();
  await new Promise((r) => setTimeout(r, 50));

  const ringing = calls.call?.phase;
  if (calls.call) await calls.decline();
  expect(ringing).toBeUndefined();
});

test('tras borrar una solicitud, si vuelve a escribir es otra solicitud y no suena', async () => {
  const srv = new FakeCallServer();
  const calls = new CallManager({ runtime: marta, api: srv.api(MARTA), engine: srv.engine });
  await eva.sendText(MARTA, 'social', 'hola guapa');
  await marta.sync();
  expect(await marta.requests('social')).toHaveLength(1);
  await marta.decline(EVA, 'social');
  await eva.sendText(MARTA, 'social', 'contesta');
  await marta.sync();
  const res = {
    requests: (await marta.requests('social')).length,
    inbox: (await marta.conversations('social')).some((c) => c.peerId === EVA),
  };
  await marta.markRead('social', EVA);
  await eva.sync();
  expect((await eva.thread('social', MARTA)).some((m) => m.readAt)).toBe(false);
  await raw(eva, MARTA, {
    kind: 'call',
    callId: uuidv7(),
    action: 'invite',
    video: false,
    key: Buffer.alloc(32).toString('base64'),
  });
  await marta.sync();
  await new Promise((r) => setTimeout(r, 50));
  expect(calls.call).toBeNull();

  expect(res).toEqual({ requests: 1, inbox: false });
});

test('un miembro no puede congelar el grupo con una revisión enorme', async () => {
  const gid = await marta.createGroup('social', 'Piso', [LAIA, EVA]);
  await laia.sync();
  await eva.sync();
  const { mode: _m, left: _l, ...g } = (await eva.group(gid))!;
  for (const to of [MARTA, LAIA])
    await raw(
      eva,
      to,
      { kind: 'group', group: { ...g, revision: Number.MAX_SAFE_INTEGER } },
      { groupId: gid },
    );
  await marta.sync();
  await laia.sync();
  await marta
    .updateGroup(gid, (s) => ({ ...s, members: s.members.filter((m) => m.accountId !== EVA) }))
    .catch(() => undefined);
  await laia.sync();

  expect((await laia.group(gid))!.members.map((m) => m.accountId)).not.toContain(EVA);
});

test('un mensaje de grupo social no entra en la bandeja de Citas', async () => {
  const m = await server.runtime(PAU, PROFILES, {
    rules: { dating: { allows: async () => false } },
  });
  const gid = await eva.createGroup('social', 'x', [PAU]);
  await raw(eva, PAU, { kind: 'text', text: 'sin match' }, { groupId: gid, mode: 'dating' });
  await m.sync();

  expect(await m.conversations('dating')).toHaveLength(0);
});

test('borrar para todos borra también la copia descifrada', async () => {
  server.localFiles.set('file:///f.jpg', new Uint8Array([1, 2, 3]));
  await laia.sendFile(MARTA, 'social', { uri: 'file:///f.jpg', type: 'image', mime: 'image/jpeg' });
  await marta.sync();
  const m = (await marta.thread('social', LAIA)).find((x) => x.body.kind === 'attachment')!;
  if (m.body.kind !== 'attachment') throw new Error('Falta el adjunto');
  const uri = await marta.openAttachment(m.body.attachment);
  await laia.remove((await laia.thread('social', MARTA)).find((x) => x.id === m.id)!);
  await marta.sync();

  expect(server.localFiles.has(uri)).toBe(false);
});

test('el aviso de temporales no lo puede borrar quien los activó', async () => {
  const t = uuidv7();
  await raw(laia, MARTA, { kind: 'timer', seconds: 86400 }, { id: t });
  await raw(laia, MARTA, { kind: 'delete', targetId: t });
  await marta.sync();
  expect((await marta.message(t))!.body.kind).toBe('system');
});

test('reutilizar el id de otro en el grupo no tapa su mensaje', async () => {
  const gid = await laia.createGroup('social', 'Piso', [MARTA, EVA]);
  await marta.sync();
  await eva.sync();
  const stolen = uuidv7();
  await raw(eva, MARTA, { kind: 'text', text: 'ja' }, { id: stolen, groupId: gid });
  await raw(
    laia,
    MARTA,
    { kind: 'text', text: 'no abráis la puerta' },
    { id: stolen, groupId: gid },
  );
  await marta.sync();

  expect(await texts(marta, gid)).toContain('no abráis la puerta');
});

test('un miembro con identidad nueva no hace fallar el envío al grupo ni lo oculta', async () => {
  const gid = await marta.createGroup('social', 'Piso', [LAIA, EVA]);
  await laia.sync();
  await eva.sync();
  await server.runtime(EVA, PROFILES); // Eva reinstala
  await marta.sendText(gid, 'social', 'hola grupo');
  await laia.sync();

  expect(await texts(marta, gid)).toContain('hola grupo');
});

test('restaurar la copia no enseña los chats ocultos', async () => {
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, true);
  expect(await marta.conversations('social')).toHaveLength(0);
  const fresh = await server.runtime(PAU, PROFILES); // móvil nuevo sin ajustes
  await fresh.restore(await marta.history());

  expect(await fresh.conversations('social')).toHaveLength(0);
});

test('en un grupo de solo administradores un miembro no hace sonar a todos', async () => {
  const srv = new FakeCallServer();
  const calls = new CallManager({ runtime: marta, api: srv.api(MARTA), engine: srv.engine });
  const gid = await laia.createGroup('social', 'Avisos', [MARTA, EVA]);
  await laia.updateGroup(gid, (g) => ({ ...g, settings: { ...g.settings, onlyAdminsSend: true } }));
  await marta.sync();
  await eva.sync();
  await raw(
    eva,
    MARTA,
    {
      kind: 'call',
      callId: uuidv7(),
      action: 'invite',
      video: false,
      key: Buffer.alloc(32).toString('base64'),
    },
    { groupId: gid },
  );
  await marta.sync();
  await new Promise((r) => setTimeout(r, 50));
  expect(calls.call).toBeNull();
  expect(phase).toBeUndefined();
});

test('un miembro no pone etiquetas a otros', async () => {
  const gid = await marta.createGroup('social', 'Piso', [LAIA, EVA]);
  await laia.sync();
  await eva.sync();
  const { mode: _m, left: _l, ...g } = (await eva.group(gid))!;
  await raw(
    eva,
    MARTA,
    { kind: 'group', group: { ...g, revision: 1, labels: { [LAIA]: 'Estafadora' } } },
    { groupId: gid },
  );
  await marta.sync();
  expect((await marta.group(gid))!.labels).toEqual({});
});
