import { ChatContentSchema, type GroupStamp } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { ApiError } from '@/api/client';
import type { MessagingRuntime } from '@/messaging/runtime';
import {
  add,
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
  wait,
  X,
} from '@/testing/phones';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

/** Miembros con una app modificada que intentan mandar más de lo que les toca (ronda 4). */
beforeEach(restart);

const HOUR = 3600_000;

/** Un sobre hecho a mano, con lo que la app nunca mandaría pero con la forma que se acepta. */
const forge = (r: MessagingRuntime, to: string[], body: object, sentAt = now().toISOString()) =>
  r['client'].sendToMany(
    to,
    ChatContentSchema.parse({ v: 1, id: uuidv7(), sentAt, mode: 'social', ...body }),
  );

const stateOf = async (r: MessagingRuntime, g: string) => {
  const { id, name, revision, members: people, settings, labels } = (await r.group(g))!;
  return { id, name, revision, members: people, settings, labels };
};
const setRole = (r: MessagingRuntime, g: string, who: string, role: 'admin' | 'member') =>
  r.updateGroup(g, (s) => ({
    ...s,
    members: s.members.map((m) => (m.accountId === who ? { ...m, role } : m)),
  }));
const roleOf = async (r: MessagingRuntime, g: string, who: string) =>
  (await r.group(g))!.members.find((m) => m.accountId === who)?.role;
const lastBody = async (r: MessagingRuntime, g: string) =>
  (await r.thread('social', g)).at(-1)!.body;

/** M crea un grupo con los demás y pasa una hora. */
async function group(...others: string[]) {
  const all = await Promise.all([M, ...others].map((id) => phone(id)));
  await friends(...all);
  const g = await all[0]!.createGroup('social', 'G', others);
  await settle(...all);
  wait(HOUR);
  return { g, all };
}

test.each([5_000, 50_000, 70_000])(
  'quien ha sido expulsado no vuelve diciendo que lo hizo antes, a los %d ms (R4A-02)',
  async (gap) => {
    const { g, all } = await group(L, J);
    const [m, l, j] = all as [MessagingRuntime, MessagingRuntime, MessagingRuntime];
    await setRole(m, g, L, 'admin');
    await settle(...all);
    wait(HOUR);
    const before = await stateOf(l, g);
    await remove(m, g, L);
    await settle(...all);
    wait(gap);
    const earlier = new Date(now().getTime() - gap - 2_000).toISOString();
    const change = { set: [], out: [M] };
    await forge(l, [M, J], { kind: 'group', groupId: g, group: before, change }, earlier);
    await settle(m, j);
    for (const r of [m, j]) expect(await members(r, g)).toEqual([M, J].sort());
  },
);

test.each(['admin', 'member'] as const)(
  'renovarse a uno mismo por delante del reloj no impide la expulsión: %s (R4A-01)',
  async (role) => {
    const { g, all } = await group(L, J);
    const [m, l, j] = all as [MessagingRuntime, MessagingRuntime, MessagingRuntime];
    if (role === 'admin') await setRole(m, g, L, role);
    await settle(...all);
    const future = new Date(now().getTime() + 290_000).toISOString();
    const change = { set: [{ accountId: L, role }], out: [] };
    const body = { kind: 'group', groupId: g, group: await stateOf(l, g), change };
    await forge(l, [M, J], body, future);
    await settle(m, j);
    await remove(m, g, L);
    await settle(m, j);
    for (const r of [m, j]) expect(await members(r, g)).toEqual([M, J].sort());
  },
);

test('a quien no manda no se le cree que otra persona le dio el mando (R4A-03)', async () => {
  const { g, all } = await group(L, J);
  const [m, l] = all as [MessagingRuntime, MessagingRuntime];
  // Alguien de fuera escribe al grupo: M pregunta a los demás cómo está.
  await forge(await phone(X), [M], { kind: 'text', groupId: g, text: 'hola' });
  await m.sync();
  await m.sync();
  const at = now().toISOString();
  const stamps: Record<string, GroupStamp> = { [L]: { at, id: uuidv7(), by: M, was: 'member' } };
  const state = await stateOf(l, g);
  const people = state.members.map((p) => (p.accountId === L ? { ...p, role: 'admin' } : p));
  await forge(l, [M], { kind: 'group', groupId: g, group: { ...state, members: people }, stamps });
  await m.sync();
  expect(await roleOf(m, g, L)).toBe('member');
});

test('los sellos no crecen sin fin ni impiden añadir a alguien (R4A-04)', async () => {
  const { g, all } = await group(L, J);
  const [m, l, j] = all as [MessagingRuntime, MessagingRuntime, MessagingRuntime];
  const x = await phone(X);
  await m.updateGroup(g, (s) => ({ ...s, settings: { ...s.settings, onlyAdminsAdd: false } }));
  await settle(...all);
  const state = await stateOf(l, g);
  for (const series of [1, 2]) {
    const set = Array.from({ length: 250 }, (_, i) => ({
      accountId: `01900000-0000-7000-8000-${series}${String(i).padStart(11, '0')}`,
      role: 'member',
    }));
    await forge(l, [M, J], { kind: 'group', groupId: g, group: state, change: { set, out: [] } });
  }
  await settle(m, j);
  wait(HOUR);
  const real = [M, L, J];
  await m.updateGroup(g, (s) => ({
    ...s,
    members: s.members.filter((p) => real.includes(p.accountId)),
  }));
  expect(Object.keys((await m.group(g))!.stamps!).length).toBeLessThan(80);
  wait(HOUR);
  await add(m, g, X);
  await settle(m, j, x);
  for (const r of [m, j, x]) expect(await members(r, g)).toEqual([...real, X].sort());
});

test('un móvil ajeno en la cuenta sigue avisando después de darse de alta otra vez (R4A-05)', async () => {
  const store = new MemoryMessagingStore();
  const start = () => net.server.runtime(M, PROFILES, { now, store });
  const m = await start();
  const l = await phone(L);
  await friends(m, l);
  await m.sendText(L, 'social', 'a');
  await settle(m, l);
  await phone(M, 2);
  // El servidor ya no conoce este móvil: al arrancar se vuelve a dar de alta.
  const real = net.server.api.bind(net.server);
  const keyCount = jest.fn().mockRejectedValueOnce(new ApiError('NOT_FOUND', 'x', 404));
  net.server.api = (...args) => {
    const api = real(...args);
    return { ...api, keyCount: () => keyCount() ?? api.keyCount() };
  };
  const again = await start();
  await again.sendText(L, 'social', 'b');
  await again.sync();
  expect(keyCount).toHaveBeenCalled();
  expect(again.newDeviceOf.has(M)).toBe(true);
});

test('de un grupo sin aceptar no sale nada: no se sabe cuándo se abre la app (R4A-06)', async () => {
  const [m, x] = [await phone(M), await phone(X)];
  const g = await x.createGroup('social', 'Spam', [M]);
  await settle(m, x);
  const before = net.server.waitingFor(X);
  await forge(x, [M], { kind: 'groupRequest', groupId: g });
  await m.sync();
  expect(net.server.waitingFor(X)).toBe(before);
});

test('un aviso lo firma quien lo cuenta, aunque diga que fue otra persona (R4A-07)', async () => {
  const { g, all } = await group(L, J, X);
  const [m, l, j] = all as [MessagingRuntime, MessagingRuntime, MessagingRuntime];
  await setRole(m, g, L, 'admin');
  await settle(...all);
  wait(HOUR);
  const state = await stateOf(l, g);
  const without = { ...state, members: state.members.filter((p) => p.accountId !== X) };
  const at = now().toISOString();
  const stamps: Record<string, GroupStamp> = { [X]: { at, id: uuidv7(), by: M, was: 'member' } };
  await forge(l, [M, J], { kind: 'group', groupId: g, group: without, stamps });
  await settle(m, j);
  for (const r of [m, j])
    expect(await lastBody(r, g)).toMatchObject({ event: 'removed', actorId: L, targetIds: [X] });
});

test('a quien se expulsó no se le dice cómo se llama ahora el grupo (R4A-08)', async () => {
  const { g, all } = await group(L, J);
  const [m, l] = all as [MessagingRuntime, MessagingRuntime];
  await remove(m, g, L);
  await settle(...all);
  wait(HOUR);
  await m.updateGroup(g, (s) => ({ ...s, name: 'Cosas de L' }));
  await forge(l, [M], { kind: 'groupRequest', groupId: g });
  await m.sync();
  const { messages } = await l['client'].fetch();
  const names = messages.map(({ content }) => (content.kind === 'group' ? content.group.name : ''));
  expect(names.join()).toContain('LUMEN');
  expect(names.join()).not.toContain('Cosas de L');
});

test('con el reloj un día adelantado se puede quitar una reacción después (R4A-09)', async () => {
  let fast = 24 * HOUR;
  const l = await phone(L);
  const m = await net.server.runtime(M, PROFILES, {
    now: () => new Date(now().getTime() + fast),
  });
  await friends(m, l);
  await l.sendText(M, 'social', 'q');
  await settle(m, l);
  const [q] = await m.thread('social', L);
  await m.react(q!, '❤️');
  await settle(m, l);
  expect((await l.message(q!.id))!.reactions).toEqual({ [M]: '❤️' });
  fast = 0;
  wait(60_000);
  await m.react(q!, null);
  await settle(m, l);
  expect((await l.message(q!.id))!.reactions).toEqual({});
});
