import { uuidv7 } from '@lumen/crypto';
import { createNodeOlmEngine } from '@lumen/crypto/olm';
import { CallManager } from '@/calls/manager';
import { FakeCallServer } from '@/testing/calls';
import type { MessagingRuntime } from '@/messaging/runtime';
import {
  add,
  DAY,
  friends,
  J,
  L,
  M,
  members,
  net,
  now,
  phone,
  PROFILES,
  remove,
  restart,
  settle,
  texts,
  wait,
  X,
} from '@/testing/phones';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

/** Una cuenta con dos móviles, móviles que han estado fuera y copias viejas (ronda 3). */
beforeEach(restart);

test('dos administradores añaden a la vez: todos acaban con el mismo grupo (R3B-02)', async () => {
  const all = [await phone(M), await phone(L), await phone(J), await phone(X)] as const;
  const [m, l, j, x] = all;
  await friends(...all);
  const g = await m.createGroup('social', 'G', [L]);
  await m.updateGroup(g, (s) => ({ ...s, settings: { ...s.settings, onlyAdminsAdd: false } }));
  await settle(...all);
  wait(60_000);
  await m.setTimer(g, 'social', 86_400);
  await add(m, g, J);
  await add(l, g, X);
  await settle(...all);
  for (const r of all) expect(await members(r, g)).toEqual([M, L, J, X].sort());
  for (const r of all) expect((await r.chat(g, 'social')).timer).toBe(86_400);
  await j.sendText(g, 'social', 'soy J');
  await settle(...all);
  expect(await texts(x, g)).toEqual(['soy J']);
});

test('una copia vieja no vuelve a meter en el grupo a quien se expulsó (R3B-01)', async () => {
  const all = [await phone(M), await phone(L), await phone(J)] as const;
  const [m, l, j] = all;
  await friends(...all);
  const g = await m.createGroup('social', 'G', [L, J]);
  await settle(...all);
  const copy = await l.history();
  wait(60_000);
  await remove(m, g, J);
  await settle(...all);

  const fresh = await net.server.runtime(L, PROFILES, { now });
  await fresh.restore(copy);
  await m.acceptIdentity(L).catch(() => undefined);
  await settle(m, fresh, m, fresh);
  expect(await members(fresh, g)).toEqual([M, L].sort());
  await fresh.sendText(g, 'social', 'sin J');
  expect(net.server.waitingFor(J)).toBe(0);
  expect(await texts(j, g)).toEqual([]);
});

test('el segundo móvil recibe el grupo de la propia cuenta y lo que se escribe en él (R3B-03)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await friends(m, l);
  const g = await m.createGroup('social', 'G', [L]);
  await settle(m, l);
  const other = await phone(M, 2);
  await l.sendText(g, 'social', 'hola');
  await settle(m, l, other);
  await settle(m, l, other);
  expect(await members(other, g)).toEqual([M, L].sort());
  expect(await texts(other, g)).toEqual(['hola']);
});

test('lo leído y lo aceptado en un móvil vale en el otro, sin decírselo a nadie (R3B-06)', async () => {
  const [m, l, other] = [await phone(M), await phone(L), await phone(M, 2)];
  await m.setReadReceipts(false);
  await l.sendText(M, 'social', 'hola');
  await settle(m, l, other);
  expect((await other.requests('social')).length).toBe(1);
  await m.accept(L, 'social');
  await settle(m, other);
  await m.markRead('social', L);
  await settle(m, other);
  expect((await other.requests('social')).length).toBe(0);
  expect((await other.conversations('social')).map((c) => c.unread)).toEqual([0]);
  expect(net.server.waitingFor(L)).toBe(0);
});

test('lo decidido en un móvil no se le puede mandar desde otra cuenta (R3B-06)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await l.sendText(M, 'social', 'hola');
  await m.sync();
  await l.send(M, 'social', { kind: 'own', action: 'accepted', peerId: L } as never);
  await m.sync();
  expect((await m.requests('social')).length).toBe(1);
});

test('con dos móviles gana la última reacción y la última corrección, no la que llega última (R3B-07)', async () => {
  const [m, l, other] = [await phone(M), await phone(L), await phone(M, 2)];
  await friends(m, l, other);
  await m.sendText(L, 'social', 'uno');
  await settle(m, l, other);
  const mine = async (r: MessagingRuntime, peer: string) => (await r.thread('social', peer))[0]!;
  net.server.offline = true;
  await m.react(await mine(m, L), '👍').catch(() => undefined);
  await m.edit(await mine(m, L), 'vieja').catch(() => undefined);
  net.server.offline = false;
  wait(1_000);
  await other.react(await mine(other, L), '❤️');
  await other.edit(await mine(other, L), 'nueva');
  await m.flushPending();
  await settle(m, l, other);
  for (const [r, peer] of [
    [m, L],
    [other, L],
    [l, M],
  ] as const) {
    expect(await mine(r, peer)).toMatchObject({
      body: { text: 'nueva' },
      reactions: { [M]: '❤️' },
    });
  }
});

test('un plazo puesto sin red no pisa al que se puso después (R3B-08)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await friends(m, l);
  net.server.offline = true;
  await m.setTimer(L, 'social', 604_800).catch(() => undefined);
  net.server.offline = false;
  wait(60_000);
  await l.setTimer(M, 'social', 86_400);
  await m.flushPending();
  await settle(m, l);
  expect((await m.chat(L, 'social')).timer).toBe(86_400);
  expect((await l.chat(M, 'social')).timer).toBe(86_400);
});

test('lo que se escribió antes de salir del grupo llega (R3B-09)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await friends(m, l);
  const g = await m.createGroup('social', 'G', [L]);
  await settle(m, l);
  net.server.offline = true;
  await l.sendText(g, 'social', 'adiós').catch(() => undefined);
  await l.leaveGroup(g).catch(() => undefined);
  net.server.offline = false;
  await l.flushPending();
  await settle(m, l);
  expect(await texts(m, g)).toEqual(['adiós']);
  expect(await members(m, g)).toEqual([M]);
});

test('si la app se cierra al expulsar, al abrirla se expulsa en todos los móviles (R3B-05)', async () => {
  const store = new MemoryMessagingStore();
  const engine = createNodeOlmEngine();
  const m = await net.server.runtime(M, PROFILES, { now, store, engine });
  const l = await phone(L);
  await friends(m, l);
  const g = await m.createGroup('social', 'G', [L, J]);
  await settle(m, l);
  // Lo apunta para mandarlo y se cierra antes de cambiarlo aquí.
  const save = store.saveGroup.bind(store);
  store.saveGroup = () => Promise.reject(new Error('app cerrada'));
  net.server.offline = true;
  await remove(m, g, J).catch(() => undefined);
  store.saveGroup = save;
  net.server.offline = false;
  const again = await net.server.runtime(M, PROFILES, { now, store, engine });
  await again.flushPending();
  await settle(again, l);
  expect(await members(again, g)).toEqual([M, L].sort());
  expect(await members(l, g)).toEqual([M, L].sort());
});

test('antes de borrar la cuenta, el grupo pasa a tener quien mande (R3B-11)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await friends(m, l);
  const g = await m.createGroup('social', 'G', [L]);
  await settle(m, l);
  await m.handOverGroups();
  await settle(m, l);
  expect((await l.group(g))!.members.find((x) => x.accountId === L)!.role).toBe('admin');
});

test('una copia sin modo se suma a lo que ya había y aplica lo que esperaba (R3A-08, R3B-04)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await friends(m, l);
  await l.sendText(M, 'social', 'secreto');
  await settle(m, l);
  const copy = await m.history();
  const old = {
    ...copy,
    chats: copy.chats.map(({ mode: _, ...c }) => ({ ...c, hidden: true })),
  };
  const fresh = await net.server.runtime(M, PROFILES, { now });
  await l.acceptIdentity(M).catch(() => undefined);
  await l.sendText(M, 'social', 'otro');
  const [first] = (await l.thread('social', M)).filter(
    (x) => x.body.kind === 'text' && x.body.text === 'secreto',
  );
  await l.remove(first!);
  await settle(fresh, l);
  await fresh.restore(old);
  expect(await fresh.chat(L, 'social')).toMatchObject({ hidden: true, accepted: true });
  expect(await texts(fresh, L)).not.toContain('secreto');
});

test('un borrador de antes de separar los modos vuelve a su chat (R3A-10)', async () => {
  const store = new MemoryMessagingStore();
  await store.savePreferences({ ...(await store.loadPreferences()), drafts: { [L]: 'a medias' } });
  await net.server.runtime(M, PROFILES, { now, store });
  expect((await store.loadPreferences()).drafts).toEqual({ [`social:${L}`]: 'a medias' });
});

/** M con dos móviles y L con uno, que ya se conocen, y las llamadas de cada uno. */
const withCalls = async () => {
  const media = new FakeCallServer();
  const phones = [await phone(M), await phone(L), await phone(M, 2)] as const;
  await friends(...phones);
  // Los móviles de la cuenta se conocen desde que uno escribe.
  await phones[0].sendText(L, 'social', 'hola');
  await settle(...phones);
  const calls = phones.map(
    (runtime) =>
      new CallManager({ runtime, api: media.api(runtime.accountId), engine: media.engine }),
  );
  return { phones, calls: calls as [CallManager, CallManager, CallManager] };
};
const pause = () => new Promise((r) => setTimeout(r, 40));

test('al contestar o rechazar en un móvil, el otro deja de sonar (R3B-10)', async () => {
  const { phones, calls } = await withCalls();
  const [m, l, other] = phones;
  const [mine, theirs, second] = calls;
  const ring = async () => {
    await theirs.start(M, 'social', false);
    await settle(m, other);
    await pause();
    expect([mine.call?.phase, second.call?.phase]).toEqual(['ringing', 'ringing']);
  };
  await ring();
  await mine.accept();
  await settle(m, other);
  await pause();
  expect([mine.call?.phase, second.call]).toEqual(['active', null]);
  expect((await other.calls())[0]!.outcome).toBe('answered');
  await mine.hangUp();
  await settle(m, l, other);
  await pause();

  await ring();
  await second.decline();
  await settle(m, l, other);
  await pause();
  expect([mine.call, second.call, theirs.call]).toEqual([null, null, null]);
  await Promise.all([mine, theirs, second].map((c) => c.dispose()));
});

test('un chat borrado mientras salía su mensaje no lo manda (R3A-11)', async () => {
  const [m, l] = [await phone(M), await phone(L)];
  await friends(m, l);
  net.server.offline = true;
  const sent = m.sendText(L, 'social', 'no salgas').catch(() => undefined);
  await sent;
  await m.forget('social', L);
  net.server.offline = false;
  await m.flushPending();
  await l.sync();
  expect(await texts(l, M)).toEqual([]);
  expect(await texts(m, L)).toEqual([]);
});

test('un cambio que confirma lo que ya había también cuenta como el último (R3A-04)', async () => {
  const { withChange } = await import('@/messaging/groups');
  const settings = { onlyAdminsSend: false, onlyAdminsAdd: false, onlyAdminsEdit: false };
  const group = {
    id: uuidv7(),
    name: 'G',
    labels: {},
    revision: 1,
    settings,
    members: [
      { accountId: M, role: 'admin' as const },
      { accountId: L, role: 'member' as const },
    ],
    mode: 'social' as const,
    left: false,
  };
  const at = (n: number) => new Date(DAY * n).toISOString();
  const kept = withChange(group, {
    change: { set: [{ accountId: L, role: 'member' }], out: [] },
    by: M,
    at: at(3),
    id: uuidv7(),
  });
  const late = withChange(kept, { change: { set: [], out: [L] }, by: M, at: at(2), id: uuidv7() });
  expect(late.members).toHaveLength(2);
});

test('un rechazo que llega tarde no borra un chat ya aceptado en el otro móvil (R9A-02)', async () => {
  const [m, l, other] = [await phone(M), await phone(L), await phone(M, 2)];
  await m.accept(J, 'social');
  await l.sendText(M, 'social', 'hola');
  await settle(m, other);
  expect(await texts(other, L)).toEqual(['hola']);
  await m.decline(L, 'social');
  await other.accept(L, 'social');
  await other.sendText(L, 'social', 'te contesto');
  await settle(other, l, m);
  expect(await texts(other, L)).toEqual(['hola', 'te contesto']);
  expect((await other.chat(L, 'social')).accepted).toBe(true);
});

test('en una llamada cruzada, el otro móvil de la cuenta deja de sonar (R9A-05)', async () => {
  const { phones, calls } = await withCalls();
  const [m, l, other] = phones;
  const [idle, theirs, calling] = calls;
  await calling.start(L, 'social', false);
  await theirs.start(M, 'social', false);
  await m.sync();
  await pause();
  expect(idle.call?.phase).toBe('ringing');
  await l.sync();
  await pause();
  expect([theirs.call?.id, calling.call?.phase]).toEqual([calling.call?.id, 'active']);
  await settle(other, m);
  await pause();
  expect(idle.call).toBeNull();
  await Promise.all([calling.hangUp(), theirs.hangUp()]);
});
