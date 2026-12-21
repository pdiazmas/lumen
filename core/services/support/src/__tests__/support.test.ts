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
    const [queued] = await support.cases.queue();
    expect(queued).toMatchObject({ id: opened.id, accountId: MARTA, waitingMinutes: 20 });

    await support.cases.reply(NURIA, opened.id, 'Hola, Marta. Te lo reenvío ahora.');
    const thread = await support.cases.thread(MARTA, opened.id);
    expect(thread.case).toMatchObject({ status: 'en-revision', awaiting: 'persona' });
    expect(thread.messages.map((m) => [m.from, m.staffName])).toEqual([
      ['persona', null],
      ['equipo', 'Núria'],
    ]);
    expect(await support.cases.stats()).toEqual({ pending: 0, oldestMinutes: null });

    const notices = await support.center.notices!({ accountId: MARTA, sessionId: 'sesion' });
    expect(notices).toMatchObject([{ kind: 'seguridad.soporte', ref: opened.id }]);
  });

  test('borrar la cuenta borra sus casos y nada de otras personas (SEC-32)', async () => {
    const { support } = await createTestSupport();
    await support.cases.open(MARTA, question);
    const other = await support.cases.open(LAIA, question);
    await support.cases.purgeAccount(MARTA);
    expect(await support.cases.mine(MARTA)).toEqual([]);
    expect((await support.cases.queue()).map((c) => c.id)).toEqual([other.id]);
  });

  test('nadie ve ni escribe en casos ajenos', async () => {
    const { support } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    await expect(support.cases.thread(LAIA, opened.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(support.cases.write(LAIA, opened.id, 'hola')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await support.cases.mine(LAIA)).toEqual([]);
  });

  test('escribir en un caso resuelto lo reabre; no se puede contestar uno resuelto', async () => {
    const { support } = await createTestSupport();
    const opened = await support.cases.open(MARTA, question);
    await support.cases.resolve(opened.id);
    await expect(support.cases.reply(NURIA, opened.id, 'Más')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await support.cases.write(MARTA, opened.id, 'Sigue sin llegar.');
    const [mine] = await support.cases.mine(MARTA);
    expect(mine).toMatchObject({ status: 'abierto', awaiting: 'equipo' });
  });

  test(`como mucho ${SUPPORT_OPEN_MAX} casos sin resolver a la vez`, async () => {
    const { support } = await createTestSupport();
    for (let i = 0; i < SUPPORT_OPEN_MAX; i++) await support.cases.open(MARTA, question);
    await expect(support.cases.open(MARTA, question)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
