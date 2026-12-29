import { createNodeOlmEngine } from '@lumen/crypto/olm';
import type { GroupState } from '@lumen/contracts';
import type { MessagingApi } from '@lumen/messaging/client';
import { ApiError } from '@/api/client';
import type { MessagingRuntime } from '@/messaging/runtime';
import { HELD_MAX, HELD_PER_SENDER, type Preferences } from '@/messaging/store';
import { FakeMessagingServer } from '@/testing/messaging';
import { TEST_ACCOUNT } from '@/testing/router';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

const M = TEST_ACCOUNT.id;
const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const L = id(2),
  J = id(3),
  X = id(4);
const PROFILES = [M, L, J, X].map((accountId, i) => ({
  accountId,
  username: `u${i}`,
  displayName: `P${i}`,
  verified: false,
}));

type Op = keyof MessagingApi;
class Faulty extends FakeMessagingServer {
  /** Se llama antes de cada petición: puede lanzar o quedarse esperando. */
  before: (who: string, op: Op, target?: string) => void | Promise<void> = () => undefined;
  after: (who: string, op: Op, target?: string) => void | Promise<void> = () => undefined;
  override api(who: string, device?: number): MessagingApi {
    const real = super.api(who, device) as unknown as Record<
      string,
      (a?: unknown) => Promise<unknown>
    >;
    return new Proxy(real, {
      get: (t, op: string) => async (arg?: unknown) => {
        const target =
          typeof arg === 'string'
            ? arg
            : (arg as { recipientId?: string } | undefined)?.recipientId;
        await this.before(who, op as Op, target);
        const r = await t[op]!(arg);
        await this.after(who, op as Op, target);
        return r;
      },
    }) as unknown as MessagingApi;
  }
}
const net = () => new ApiError('NETWORK', 'Sin conexión');
const gone = () => new ApiError('NOT_FOUND', 'No existe', 404);
const texts = async (r: MessagingRuntime, peer: string) =>
  (await r.thread('social', peer)).flatMap((m) => (m.body.kind === 'text' ? [m.body.text] : []));
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const device = () => ({ engine: createNodeOlmEngine(), store: new MemoryMessagingStore() });

let s: Faulty, m: MessagingRuntime, l: MessagingRuntime;
beforeEach(async () => {
  s = new Faulty();
  m = await s.runtime(M, PROFILES);
  l = await s.runtime(L, PROFILES);
  await m.accept(L, 'social');
  await l.accept(M, 'social');
});

test('cambio de grupo que falla con un miembro: no se separan los estados', async () => {
  await s.runtime(J, PROFILES);
  const g = await m.createGroup('social', 'G', [L, J]);
  await l.sync();
  s.before = (who, op, t) => {
    if (who === M && t === J && op === 'devices') throw net();
  };
  await m.updateGroup(g, (x) => ({ ...x, name: 'Uno' })).catch(() => undefined);
  s.before = () => undefined;
  await m.updateGroup(g, (x) => ({ ...x, name: 'Dos' }));
  await l.sync();
  expect([(await m.group(g))?.name, (await l.group(g))?.name]).toEqual(['Dos', 'Dos']);
});

test('crear grupo que falla con un miembro: no queda un grupo fantasma', async () => {
  s.before = (who, op, t) => {
    if (who === M && t === J && op === 'devices') throw gone();
  };
  await m.createGroup('social', 'G', [L, J]).catch(() => undefined);
  await l.sync();
  expect([
    (await m.conversations('social')).length,
    (await l.conversations('social')).length,
  ]).toEqual([1, 1]);
});

test('cerrar la app con un texto saliendo: no se pierde', async () => {
  const d = device();
  const j = await s.runtime(J, PROFILES, d);
  s.before = (who, op) => {
    if (who === J && op === 'send') return new Promise<void>(() => undefined);
  };
  void j.sendText(L, 'social', 'importante');
  await tick(200);
  s.before = () => undefined;
  const again = await s.runtime(J, PROFILES, { ...d, engine: createNodeOlmEngine() });
  await tick(100);
  await l.sync();
  expect({
    pend: (await again.pendingIn(L, 'social')).length,
    mio: await texts(again, L),
    laia: await texts(l, J),
  }).toEqual({ pend: 0, mio: ['importante'], laia: ['importante'] });
});

test('mismo texto tras cerrar la app justo después de enviar: llegan los dos', async () => {
  const d = device();
  const j = await s.runtime(J, PROFILES, d);
  // Se cierra entre guardar el mensaje y borrar «unsent».
  const save = d.store.savePreferences.bind(d.store);
  let n = 0;
  d.store.savePreferences = async (p) => {
    if (++n === 2) return new Promise<void>(() => undefined);
    return save(p);
  };
  void j.sendText(L, 'social', 'ok');
  await tick(200);
  d.store.savePreferences = save;
  const again = await s.runtime(J, PROFILES, { ...d, engine: createNodeOlmEngine() });
  await again.sendText(L, 'social', 'ok');
  await l.sync();
  expect([await texts(again, L), await texts(l, J)]).toEqual([
    ['ok', 'ok'],
    ['ok', 'ok'],
  ]);
});

/** Empieza a vaciar la cola con el primer envío retenido hasta llamar a `open`. */
const stuckFlush = async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  s.before = (who, op) => (who === M && op === 'send' ? gate : undefined);
  const flushing = m.flushPending();
  await tick(50);
  return { open, flushing };
};

test('escribir mientras se vacía la cola: el nuevo también sale', async () => {
  s.offline = true;
  await m.sendText(L, 'social', 'uno');
  s.offline = false;
  const { open, flushing } = await stuckFlush();
  const second = m.sendText(L, 'social', 'dos');
  await tick(50);
  open();
  await flushing;
  await second;
  await tick(100);
  await l.sync();
  expect({ pend: (await m.pendingIn(L, 'social')).length, l: await texts(l, M) }).toEqual({
    pend: 0,
    l: ['uno', 'dos'],
  });
});

test('descartar un pendiente mientras se vacía la cola: no se envía', async () => {
  s.offline = true;
  await m.sendText(L, 'social', 'uno');
  await m.sendText(L, 'social', 'NO ENVIAR');
  s.offline = false;
  const { open, flushing } = await stuckFlush();
  const no = (await m.pendingIn(L, 'social')).find(
    (p) => p.message.body.kind === 'text' && p.message.body.text === 'NO ENVIAR',
  )!;
  await m.discardPending(no.message.id);
  open();
  await flushing;
  await l.sync();
  expect(await texts(l, M)).toEqual(['uno']);
});

test('503 al vaciar la cola no obliga a reintentar a mano', async () => {
  s.offline = true;
  await m.sendText(L, 'social', 'uno');
  s.offline = false;
  s.before = (who, op) => {
    if (who === M && op === 'send') throw new ApiError('INTERNAL', 'x', 503);
  };
  await m.flushPending();
  s.before = () => undefined;
  await m.sync();
  await m.flushPending();
  expect((await m.pendingIn(L, 'social')).length).toBe(0);
});

test('mensaje de un miembro que llega antes que la creación del grupo', async () => {
  const j = await s.runtime(J, PROFILES);
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  s.before = (who, op, t) => (who === M && op === 'devices' && t === J ? gate : undefined);
  const creating = m.createGroup('social', 'G', [L, J]);
  await tick(100);
  await l.sync();
  const g = (await l.conversations('social'))[0]!.peerId;
  await l.sendText(g, 'social', 'primera!');
  await j.sync();
  open();
  await creating;
  await j.sync();
  expect(await texts(j, g)).toEqual(['primera!']);
});

test('reacción y voto que llegan antes que su mensaje en un grupo', async () => {
  const j = await s.runtime(J, PROFILES);
  const g = await m.createGroup('social', 'G', [L, J]);
  await l.sync();
  await j.sync();
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  s.before = (who, op, t) => (who === M && op === 'devices' && t === J ? gate : undefined);
  const sending = m.sendText(g, 'social', 'cena?');
  await tick(100);
  await l.sync();
  const msg = (await l.thread('social', g)).find((x) => x.body.kind === 'text')!;
  await l.react(msg, '👍');
  await j.sync();
  open();
  await sending;
  await j.sync();
  expect((await j.message(msg.id))?.reactions).toEqual({ [L]: '👍' });
});

test('dos administradores a la vez acaban con el mismo grupo', async () => {
  const j = await s.runtime(J, PROFILES);
  const g = await m.createGroup('social', 'G', [L, J]);
  await m.updateGroup(g, (x) => ({
    ...x,
    members: x.members.map((y) => (y.accountId === L ? { ...y, role: 'admin' as const } : y)),
  }));
  await l.sync();
  await j.sync();
  await Promise.all([
    m.updateGroup(g, (x) => ({ ...x, name: 'De Marta' })),
    l.updateGroup(g, (x) => ({ ...x, name: 'De Laia' })),
  ]);
  for (const r of [m, l, j]) await r.sync();
  const names = await Promise.all([m, l, j].map(async (r) => (await r.group(g))?.name));
  expect(new Set(names).size).toBe(1);
});

test('móvil nuevo: los mensajes de sus grupos no se tiran', async () => {
  const g = await m.createGroup('social', 'G', [L]);
  await l.sync();
  await m.sendText(g, 'social', 'antes');
  await l.sync();
  const backup = await l.history();
  const l2 = await s.runtime(L, PROFILES); // reinstalación
  await l2.restore(backup);
  await m.acceptIdentity(L);
  await m.sendText(g, 'social', 'después');
  await l2.sync();
  expect(await texts(l2, g)).toEqual(['antes', 'después']);
});

test('la transcripción de una nota no resucita un mensaje borrado para todos', async () => {
  await m.sendText(L, 'social', 'secreto');
  await l.sync();
  const old = (await l.thread('social', M))[0]!;
  const sent = (await m.thread('social', L))[0]!;
  await m.remove(sent);
  await l.sync();
  await l.saveTranscript(old, 'texto transcrito');
  expect((await l.message(old.id))?.body.kind).toBe('deleted');
});

test('leído sin conexión: la confirmación sale al volver', async () => {
  await m.sendText(L, 'social', 'hola');
  await l.sync();
  s.offline = true;
  await l.markRead('social', M).catch(() => undefined);
  s.offline = false;
  await l.markRead('social', M);
  await l.sync();
  await l.flushPending();
  await m.sync();
  expect((await m.thread('social', L))[0]!.readAt).toBeDefined();
});

class Slow extends MemoryMessagingStore {
  override async loadPreferences() {
    const p = await super.loadPreferences();
    await tick(5);
    return p;
  }
  override async savePreferences(p: Preferences) {
    await tick(5);
    return super.savePreferences(p);
  }
}

test('apagar las confirmaciones mientras sale un mensaje se mantiene', async () => {
  const store = new Slow();
  const j = await s.runtime(J, PROFILES, { store });
  const sending = j.sendText(L, 'social', 'hola');
  for (let i = 0; i < 1; i++) await tick(8);
  await j.setReadReceipts(false);
  await sending;
  const a = (await j.preferences()).readReceipts;
  // y al revés: el pendiente guardado se pierde al cambiar un ajuste a la vez
  s.offline = true;
  await Promise.all([j.setReadReceipts(true), j.sendText(L, 'social', 'pend')]);

  expect({ a, pend: (await store.listOutgoing()).length }).toEqual({ a: false, pend: 1 });
});

test('la confirmación (ack) perdida no da un falso «mensaje ilegible»', async () => {
  await m.sendText(L, 'social', 'uno');
  await l.sync();
  await m.sendText(L, 'social', 'dos');
  s.before = (who, op) => {
    if (who === L && op === 'ack') throw net();
  };
  await l.sync().catch(() => undefined);
  s.before = () => undefined;
  await l.sync();
  expect({ t: await texts(l, M), u: [...l.unreadableFrom] }).toEqual({ t: ['uno', 'dos'], u: [] });
});

test('un sobre ilegible confirmado antes de un fallo de red sigue avisando', async () => {
  await m.sendText(L, 'social', 'uno');
  await l.sync();
  await m.sendText(L, 'social', 'roto');
  const q = (s as unknown as { queues: Map<string, { body: string }[]> }).queues.get(`${L}:1`)!;
  q[0]!.body = 'AAAA' + q[0]!.body.slice(4);
  for (let i = 0; i < 100; i++) await m.sendText(L, 'social', `n${i}`);
  let calls = 0;
  s.before = (who, op) => {
    if (who === L && op === 'inbox' && ++calls === 2) throw net();
  };
  await l.sync().catch(() => undefined);
  s.before = () => undefined;
  await l.sync();
  expect({ n: (await l.thread('social', M, 200)).length, u: [...l.unreadableFrom] }).toEqual({
    n: 101,
    u: [M],
  });
});

test('identidad nueva de un miembro: hay aviso para aceptarla', async () => {
  const g = await m.createGroup('social', 'G', [L]);
  await l.sync();
  await s.runtime(L, PROFILES);
  await m.sendText(g, 'social', 'hola').catch(() => undefined);
  expect([...m.identityChanges]).toEqual([L]);
});

test('pendiente de un grupo del que te quitan: no desaparece sin decir nada', async () => {
  const g = await m.createGroup('social', 'G', [L]);
  await l.sync();
  s.offline = true;
  await l.sendText(g, 'social', 'hola');
  s.offline = false;
  await m.updateGroup(g, (x) => ({ ...x, members: x.members.filter((y) => y.accountId !== L) }));
  await l.sync();
  await l.flushPending();
  expect((await l.pendingIn(g, 'social')).length + (await texts(l, g)).length).toBe(1);
});

test('grupo de 150 con el límite de 120 envíos por minuto', async () => {
  const people = Array.from({ length: 149 }, (_, i) => id(1000 + i));
  // Solo hace falta el paquete público: todos comparten el dispositivo de Laia salvo el id.
  const devs = (s as unknown as { devices: Map<string, object[]> }).devices;
  for (const p of people) devs.set(p, [{ ...devs.get(L)![0], oneTimeKeys: [] }]);
  let sent = 0;
  s.before = (who, op) => {
    if (who === M && op === 'send' && ++sent > 120) throw new ApiError('RATE_LIMITED', 'x', 429);
  };
  const r = await m.createGroup('social', 'Grande', people).then(
    () => 'ok',
    (e) => String(e),
  );
  // Pasado el minuto se envía solo a quien faltaba.
  const reached = Math.min(sent, 120);
  sent = 0;
  await m.flushPending();
  expect({ r, reached, after: sent }).toEqual({ r: 'ok', reached: 120, after: 29 });
});

const PHOTO = { type: 'image', mime: 'image/jpeg' } as const;
/** Un archivo por enviar en este «móvil». */
const photo = (uri: string) => {
  s.localFiles.set(uri, new Uint8Array([1, 2, 3]));
  return { ...PHOTO, uri };
};
const heldUpload = () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const { files } = s;
  s.files = () => {
    const real = files.call(s);
    return { ...real, upload: async (uri) => gate.then(() => real.upload(uri)) };
  };
  return open;
};

test('un archivo que tarda en subir no retiene los textos de detrás', async () => {
  const open = heldUpload();
  const j = await s.runtime(J, PROFILES);
  const sending = j.sendFile(L, 'social', photo('f:video'));
  await tick(50);
  await j.sendText(L, 'social', 'te mando un vídeo');
  expect((await j.pendingIn(L, 'social')).map((p) => p.leaving)).toEqual([true]);
  await l.sync();
  expect(await texts(l, J)).toEqual(['te mando un vídeo']);
  open();
  await sending;
  await l.sync();
  expect(await l.thread('social', J)).toHaveLength(2);
});

test('un archivo descartado mientras sube no se envía', async () => {
  const open = heldUpload();
  const j = await s.runtime(J, PROFILES);
  const sending = j.sendFile(L, 'social', photo('f:no'));
  await tick(50);
  await j.discardPending((await j.pendingIn(L, 'social'))[0]!.message.id);
  open();
  await sending;
  await j.flushPending();
  await l.sync();
  expect(await l.thread('social', J)).toEqual([]);
  expect(await j.thread('social', L)).toEqual([]);
  expect(await j['deps'].store.listOutgoing()).toEqual([]);
});

test('el servidor falla con un chat: los demás salen', async () => {
  const j = await s.runtime(J, PROFILES);
  s.offline = true;
  await m.sendText(L, 'social', 'para Laia');
  await m.sendText(J, 'social', 'para Jordi');
  s.offline = false;
  s.before = (who, op, t) => {
    if (who === M && op === 'send' && t === L) throw new ApiError('INTERNAL', 'x', 503);
  };
  await m.flushPending();
  await j.sync();
  expect({ jordi: await texts(j, M), laia: (await m.pendingIn(L, 'social')).length }).toEqual({
    jordi: ['para Jordi'],
    laia: 1,
  });
});

test('un archivo rechazado se queda como «No enviado» y se puede repetir', async () => {
  s.refuses.add(L);
  await expect(m.sendFile(L, 'social', photo('f:1'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const [refused] = await m.pendingIn(L, 'social');
  expect(refused?.failed).toBe(true);
  s.refuses.clear();
  await m.retryPending(refused!.message.id);
  await l.sync();
  expect(await l.thread('social', M)).toHaveLength(1);
});

test('una edición sin conexión que llega tarde se deshace y se avisa', async () => {
  let clock = 0;
  const now = () => new Date(Date.now() + clock);
  s.now = now;
  const j = await s.runtime(J, PROFILES, { now });
  await j.sendText(L, 'social', 'a las 9');
  const [sent] = await j.thread('social', L);
  s.offline = true;
  await j.edit(sent!, 'a las 10');
  // Nadie edita dos veces en el mismo milisegundo, y con esa hora se sabe cuál es la última.
  await new Promise((resolve) => setTimeout(resolve, 2));
  await j.edit(sent!, 'a las 11');
  expect(await texts(j, L)).toEqual(['a las 11']);
  clock = 40 * 60_000;
  s.offline = false;
  await j.flushPending();
  await l.sync();
  expect({ mio: await texts(j, L), laia: await texts(l, J), aviso: [...j.editUndoneIn] }).toEqual({
    mio: ['a las 9'],
    laia: ['a las 9'],
    aviso: [L],
  });
});

test('borrar un reenvío no se lleva el archivo del original (SEC2-10)', async () => {
  await m.sendFile(L, 'social', photo('f:1'));
  await l.sync();
  const [original] = await l.thread('social', M);
  if (original?.body.kind !== 'attachment') throw new Error('sin adjunto');
  const uri = await l.openAttachment(original.body.attachment);
  await s.runtime(J, PROFILES);
  await l.forward(original, J);
  const [copy] = await l.thread('social', J);
  await l.remove(copy!);
  expect(s.localFiles.has(uri)).toBe(true);
  await l.forget('social', M);
  expect(s.localFiles.has(uri)).toBe(false);
});

test('un adjunto que está a punto de caducar se vuelve a subir al reenviarlo', async () => {
  await m.sendFile(L, 'social', photo('f:1'));
  await l.sync();
  const [received] = await l.thread('social', M);
  if (received?.body.kind !== 'attachment') throw new Error('sin adjunto');
  const { attachment } = received.body;
  await s.runtime(J, PROFILES);
  const old = { ...received, sentAt: new Date(Date.now() - 25 * 86_400_000).toISOString() };
  await expect(l.forward(old, J)).rejects.toMatchObject({ code: 'FILE_EXPIRED' });
  await l.openAttachment(attachment);
  await l.forward(old, J);
  const [copy] = await l.thread('social', J);
  expect(copy?.body.kind === 'attachment' && copy.body.attachment.id !== attachment.id).toBe(true);
});

test('una desconocida no echa fuera lo que espera de los demás (SEC2-16)', async () => {
  const store = new MemoryMessagingStore();
  const held = (n: number, senderId: string) => ({
    id: id(5000 + n),
    targetId: id(9000),
    senderId,
    peerId: senderId,
    content: {} as never,
  });
  await store.hold(held(0, L));
  for (let n = 1; n <= HELD_MAX + 100; n++) await store.hold(held(n, X));
  const kept = await store.listHeld(id(9000));
  expect([kept.length, kept[0]!.senderId]).toEqual([HELD_PER_SENDER + 1, L]);
});

/** Grupo de Marta (administradora) con Laia, Jordi y Xavi, y todos al día. */
const crew = async () => {
  const j = await s.runtime(J, PROFILES);
  const x = await s.runtime(X, PROFILES);
  const g = await m.createGroup('social', 'G', [L, J, X]);
  const all = [m, l, j, x];
  const settle = async () => {
    for (let i = 0; i < 2; i++) for (const r of all) await r.sync();
  };
  await settle();
  const members = async (r: MessagingRuntime) =>
    (await r.group(g))!.members.map((y) => y.accountId);
  const promote = (who: string) =>
    m.updateGroup(g, (y) => ({
      ...y,
      members: y.members.map((z) => (z.accountId === who ? { ...z, role: 'admin' } : z)),
    }));
  const without = (who: string) => (y: GroupState) => ({
    ...y,
    members: y.members.filter((z) => z.accountId !== who),
  });
  return { g, j, x, settle, members, promote, without };
};

test('un cambio hecho con el grupo viejo no vuelve a meter a quien se expulsó (GRP2-01)', async () => {
  const { g, j, x, settle, members, promote, without } = await crew();
  await promote(L);
  await settle();
  // Laia, sin saber de la expulsión, cambia el nombre dos veces.
  await m.updateGroup(g, without(X));
  await l.updateGroup(g, (y) => ({ ...y, name: 'Uno' }));
  await l.updateGroup(g, (y) => ({ ...y, name: 'Dos' }));
  await settle();
  for (const r of [m, l, j]) expect(await members(r)).not.toContain(X);
  expect((await m.group(g))!.name).toBe('Dos');
  expect((await x.group(g))!.left).toBe(true);
});

test('salir no se deshace con un cambio de quien aún no lo sabía (GRP2-02)', async () => {
  const { g, j, settle, members } = await crew();
  await l.leaveGroup(g);
  await m.updateGroup(g, (y) => ({ ...y, name: 'Nuevo' }));
  await settle();
  for (const r of [m, j]) expect(await members(r)).not.toContain(L);
  expect((await l.group(g))!.left).toBe(true);
  // Si la añaden a propósito, vuelve.
  await m.updateGroup(g, (y) => ({
    ...y,
    members: [...y.members, { accountId: L, role: 'member' as const }],
  }));
  await settle();
  expect((await l.group(g))!.left).toBe(false);
  for (const r of [m, j]) expect(await members(r)).toContain(L);
});

test('dos cambios seguidos en el mismo móvil se conservan los dos (GRP2-03)', async () => {
  const g = await m.createGroup('social', 'G', [L]);
  const add = (who: string) =>
    m.updateGroup(g, (y) => ({
      ...y,
      members: [...y.members, { accountId: who, role: 'member' as const }],
    }));
  await s.runtime(J, PROFILES);
  await s.runtime(X, PROFILES);
  await Promise.all([add(J), add(X)]);
  await l.sync();
  expect((await l.group(g))!.members.map((y) => y.accountId)).toEqual([M, L, J, X]);
});

test('una miembro que oculta un cambio a la administradora no evita su expulsión (SEC2-01)', async () => {
  const { g, j, settle, members, without } = await crew();
  s.before = (who, op, t) => {
    if (who === L && op === 'devices' && t === M) throw gone();
  };
  const { mode: _m, left: _l, stamps: _s, ...state } = (await l.group(g))!;
  await l.updateGroup(g, (y) => ({ ...y, revision: state.revision + 900 }));
  s.before = () => undefined;
  await m.updateGroup(g, without(L));
  await settle();
  expect(await members(j)).not.toContain(L);
});

test('el cambio de quien acaba de ascender espera a que llegue su ascenso (GRP2-06)', async () => {
  const { g, j, settle, members, promote, without } = await crew();
  // A Jordi no le llega todavía el ascenso de Laia.
  s.before = (who, op, t) => {
    if (who === M && op === 'devices' && t === J) throw net();
  };
  await promote(L);
  s.before = () => undefined;
  await l.sync();
  await l.updateGroup(g, without(X));
  await j.sync();
  expect(await members(j)).toContain(X);
  await m.flushPending();
  await settle();
  expect(await members(j)).not.toContain(X);
});

test('lo escrito sin red va a los miembros de ahora (GRP2-08)', async () => {
  const { g, settle, without } = await crew();
  s.offline = true;
  await l.sendText(g, 'social', 'entre nosotros');
  s.offline = false;
  await m.updateGroup(g, without(X));
  const before = s.waitingFor(X);
  await l.sync();
  await l.flushPending();
  expect(s.waitingFor(X)).toBe(before);
  await settle();
  expect(await texts(m, g)).toEqual(['entre nosotros']);
});

test('quien entra en un grupo sabe cuánto duran los mensajes y quién le ha añadido (GRP2-09, GRP2-13)', async () => {
  const g = await m.createGroup('social', 'G', [L]);
  await m.setTimer(g, 'social', 86_400);
  const j = await s.runtime(J, PROFILES);
  await m.updateGroup(g, (y) => ({
    ...y,
    members: [...y.members, { accountId: J, role: 'member' as const }],
  }));
  await j.sync();
  expect((await j.chat(g, 'social')).timer).toBe(86_400);
  const [notice] = await j.thread('social', g);
  expect(notice?.body).toMatchObject({ event: 'added', actorId: M, targetIds: [J] });
});

test('a una desconocida no se le contesta sola por un grupo inventado (PRI2-01)', async () => {
  const x = await s.runtime(X, PROFILES);
  const g = await x.createGroup('social', 'G', [J]);
  const group = (await x.group(g))!;
  // Xavi escribe a Laia en un grupo del que ella no sabe nada.
  await (x as unknown as { deps: { store: MemoryMessagingStore } }).deps.store.saveGroup({
    ...group,
    members: [...group.members, { accountId: L, role: 'member' }],
  });
  await x.sendText(g, 'social', '¿estás?');
  const before = s.waitingFor(X);
  await l.sync();
  expect(s.waitingFor(X)).toBe(before);
});
