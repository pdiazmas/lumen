import { SUPPORT_OPEN_MAX } from '@lumen/contracts';
import { closeTestSupport, createTestSupport } from '../testing';

afterEach(closeTestSupport);

const MARTA = '01900000-0000-7000-8000-00000000000a';
const LAIA = '01900000-0000-7000-8000-00000000000b';
const question = { topic: 'nucleo' as const, subject: 'No me llega el código', text: 'Ayuda.' };

describe('cola de soporte (TRV-08)', () => {
  test('primero quien más espera, aunque insista; lo resuelto sale de la cola', async () => {
    const { support, clock } = await createTestSupport();
    const first = await support.cases.open(MARTA, question);
    clock.offsetMs = 10 * 60_000;
    const second = await support.cases.open(LAIA, question);
    clock.offsetMs = 20 * 60_000;
    await support.cases.write(MARTA, first.id, { text: '¿Hola?' });
    const { cases, total } = await support.cases.queue();
    expect(total).toBe(2);
    expect(cases.map((c) => [c.id, c.waitingMinutes])).toEqual([
      [first.id, 20],
      [second.id, 10],
    ]);
    const { updatedAt } = await support.cases.summary(first.id);
    await support.cases.resolve(first.id, new Date(updatedAt));
    expect((await support.cases.queue()).cases.map((c) => c.id)).toEqual([second.id]);
    expect((await support.cases.mine(MARTA))[0]).toMatchObject({ awaiting: 'persona' });
  });

  test('los que ya tienen respuesta del equipo tampoco cuentan para el tope', async () => {
    const { support } = await createTestSupport();
    const [first] = await Promise.all(
      Array.from({ length: SUPPORT_OPEN_MAX }, () => support.cases.open(MARTA, question)),
    );
    await expect(support.cases.open(MARTA, question)).rejects.toMatchObject({ code: 'CONFLICT' });
    const nuria = { id: LAIA, name: 'Núria Vidal' };
    await support.cases.reply(nuria, first!.id, 'Ya está.', new Date(first!.updatedAt));
    await expect(support.cases.open(MARTA, question)).resolves.toMatchObject({ status: 'abierto' });
  });

  test('los casos resueltos no cuentan para el tope', async () => {
    const { support } = await createTestSupport();
    for (let i = 0; i < SUPPORT_OPEN_MAX; i++) {
      const { id, updatedAt } = await support.cases.open(MARTA, question);
      await support.cases.resolve(id, new Date(updatedAt));
    }
    await expect(support.cases.open(MARTA, question)).resolves.toMatchObject({ status: 'abierto' });
  });
});
