import { SUPPORT_OPEN_MAX } from '@lumen/contracts';
import { closeTestSupport, createTestSupport } from '../testing';

const MARTA = '01900000-0000-7000-8000-00000000000a';
const LAIA = '01900000-0000-7000-8000-00000000000b';
const NURIA = { id: '01900000-0000-7000-8000-0000000000f1', name: 'Núria Vidal' };
const question = {
  topic: 'nucleo' as const,
  subject: 'No me llega el código',
  text: 'Lo he pedido tres veces.',
};

afterEach(closeTestSupport);

describe('soporte con historial (TRV-08)', () => {
  test('un caso nuevo espera al equipo; al contestar le toca a la persona y ve el nombre de pila', async () => {
    const { support, clock } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    expect(opened).toMatchObject({ ref: 'S-1', status: 'abierto', awaiting: 'equipo' });

    clock.offsetMs = 20 * 60_000;
    expect(await support.cases.stats()).toEqual({ pending: 1, oldestMinutes: 20 });
    const [queued] = (await support.cases.queue()).cases;
    expect(queued).toMatchObject({ id: opened.id, accountId: MARTA, waitingMinutes: 20 });

    await support.cases.reply(
      NURIA,
      opened.id,
      'Hola, Marta. Te lo reenvío ahora.',
      new Date(opened.updatedAt),
    );
    const thread = await support.cases.thread(MARTA, opened.id);
    expect(thread.case).toMatchObject({ status: 'en-revision', awaiting: 'persona' });
    expect(thread.messages.map((m) => [m.from, m.staffName])).toEqual([
      ['persona', null],
      ['equipo', 'Núria'],
    ]);
    expect(await support.cases.stats()).toEqual({ pending: 0, oldestMinutes: null });

    const notices = await support.center.notices!({ accountId: MARTA, sessionId: 'sesion' });
    expect(notices).toMatchObject([{ kind: 'seguridad.soporte', ref: opened.id, detail: null }]);
  });

  test('borrar la cuenta borra sus casos y nada de otras personas (SEC-32)', async () => {
    const { support } = await createTestSupport();
    await support.cases.open(MARTA, question);
    const other = await support.cases.open(LAIA, question);
    await support.cases.purgeAccount(MARTA);
    expect(await support.cases.mine(MARTA)).toEqual([]);
    expect((await support.cases.queue()).cases.map((c) => c.id)).toEqual([other.id]);
  });

  test('repetir un envío con el mismo id no lo guarda dos veces (CON-02)', async () => {
    const { support, clock } = await createTestSupport();
    const id = '01900000-0000-7000-8000-0000000000c1';
    const opened = await support.cases.open(MARTA, { ...question, id });
    expect(opened.id).toBe(id);
    expect(await support.cases.open(MARTA, { ...question, id })).toEqual(opened);
    expect(await support.cases.mine(MARTA)).toHaveLength(1);
    // El id de un caso ajeno no lo abre ni dice de quién es.
    await expect(support.cases.open(LAIA, { ...question, id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const message = { id: '01900000-0000-7000-8000-0000000000c2', text: '¿Hola?' };
    await support.cases.write(MARTA, id, message);
    const once = await support.cases.thread(MARTA, id);
    clock.offsetMs = 60_000;
    await support.cases.write(MARTA, id, message);
    expect(await support.cases.thread(MARTA, id)).toEqual(once);
    expect(once.messages).toHaveLength(2);
  });

  test('nadie ve ni escribe en casos ajenos', async () => {
    const { support } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    await expect(support.cases.thread(LAIA, opened.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(support.cases.write(LAIA, opened.id, { text: 'hola' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await support.cases.mine(LAIA)).toEqual([]);
  });

  test('escribir en un caso resuelto lo reabre; no se puede contestar uno resuelto', async () => {
    const { support } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    const seenAt = new Date(opened.updatedAt);
    await support.cases.resolve(opened.id, seenAt);
    const notices = () => support.center.notices!({ accountId: MARTA, sessionId: 'sesion' });
    // También se avisa si se cierra sin haber contestado.
    expect(await notices()).toMatchObject([{ ref: opened.id, detail: 'resuelto' }]);
    await expect(support.cases.reply(NURIA, opened.id, 'Más', seenAt)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await support.cases.write(MARTA, opened.id, { text: 'Sigue sin llegar.' });
    const [mine] = await support.cases.mine(MARTA);
    expect(mine).toMatchObject({ status: 'abierto', awaiting: 'equipo' });
    expect(await notices()).toEqual([]);
  });

  test('ni contestar ni cerrar tapa un mensaje que nadie ha leído (DAT-07)', async () => {
    const { support, clock } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    const seenAt = new Date(opened.updatedAt);
    clock.offsetMs = 60_000;
    await support.cases.write(MARTA, opened.id, { text: 'Me han robado la cuenta.' });
    for (const action of [
      support.cases.resolve(opened.id, seenAt),
      support.cases.reply(NURIA, opened.id, 'Te lo reenvío.', seenAt),
    ])
      await expect(action).rejects.toMatchObject({ code: 'CONFLICT' });
    const { case: now } = await support.cases.detail(opened.id);
    expect(now).toMatchObject({ status: 'abierto', awaiting: 'equipo' });
    // Dos clics en «Responder» mandan una sola respuesta.
    clock.offsetMs = 120_000;
    const send = () => support.cases.reply(NURIA, opened.id, 'Hola.', new Date(now.updatedAt));
    const twice = await Promise.allSettled([send(), send()]);
    expect(twice.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  test('un caso cerrado por error se reabre y vuelve a la cola', async () => {
    const { support } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    await expect(support.cases.reopen(opened.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await support.cases.resolve(opened.id, new Date(opened.updatedAt));
    expect((await support.cases.resolved()).map((c) => c.id)).toEqual([opened.id]);
    expect(await support.cases.openRefs(MARTA)).toEqual([]);
    await support.cases.reopen(opened.id);
    expect(await support.cases.openRefs(MARTA)).toEqual([opened.ref]);
    expect((await support.cases.stats()).pending).toBe(1);
  });

  test(`como mucho ${SUPPORT_OPEN_MAX} casos sin resolver a la vez`, async () => {
    const { support } = await createTestSupport();
    for (let i = 0; i < SUPPORT_OPEN_MAX; i++) await support.cases.open(MARTA, question);
    await expect(support.cases.open(MARTA, question)).rejects.toMatchObject({ code: 'CONFLICT' });
    // Tampoco pidiéndolos todos a la vez.
    await Promise.allSettled(
      Array.from({ length: SUPPORT_OPEN_MAX * 2 }, () => support.cases.open(LAIA, question)),
    );
    expect(await support.cases.mine(LAIA)).toHaveLength(SUPPORT_OPEN_MAX);
  });
});
