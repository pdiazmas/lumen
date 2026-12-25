import { SUPPORT_OPEN_MAX } from '@lumen/contracts';
import { CONTACT_KEEP_DAYS } from '../support';
import { closeTestSupport, createTestSupport } from '../testing';

const NURIA = { id: '01900000-0000-7000-8000-0000000000f1', name: 'Núria Vidal' };
const letter = {
  email: 'Marta@Example.test',
  subject: 'No puedo entrar',
  text: 'He perdido el móvil y no recuerdo la contraseña.',
  language: 'ca' as const,
};

afterEach(closeTestSupport);

describe('escribir a soporte sin haber entrado (USO-05)', () => {
  test('la respuesta sale por correo en su idioma y cierra el caso', async () => {
    const send = jest.fn(async () => undefined);
    const { support } = await createTestSupport({ send });
    expect(await support.cases.contact(letter)).toEqual({ ref: 'S-1' });
    const [queued] = (await support.cases.queue()).cases;
    expect(queued).toMatchObject({ accountId: null, awaiting: 'equipo' });
    const { email } = await support.cases.detail(queued!.id);
    expect(email).toBe('marta@example.test');

    await support.cases.reply(NURIA, queued!.id, 'Hola, Marta.', new Date(queued!.updatedAt));
    expect(send).toHaveBeenCalledWith(
      { channel: 'email', address: 'marta@example.test', language: 'ca' },
      'support_reply',
      { ref: 'S-1', text: 'Hola, Marta.' },
    );
    expect((await support.cases.queue()).total).toBe(0);
  });

  test('si el correo no sale, el caso sigue esperando y sin esa respuesta', async () => {
    const { support } = await createTestSupport({
      send: () => Promise.reject(new Error('sin servicio')),
    });
    await support.cases.contact(letter);
    const [queued] = (await support.cases.queue()).cases;
    const reply = support.cases.reply(NURIA, queued!.id, 'Hola.', new Date(queued!.updatedAt));
    await expect(reply).rejects.toThrow('sin servicio');
    const { case: item, messages } = await support.cases.detail(queued!.id);
    expect(item.awaiting).toBe('equipo');
    expect(messages).toHaveLength(1);
  });

  test('repetir el envío no lo duplica y cada correo tiene su tope', async () => {
    const { support } = await createTestSupport();
    const id = '01900000-0000-7000-8000-0000000000c1';
    const sent = await support.cases.contact({ ...letter, id });
    expect(await support.cases.contact({ ...letter, id })).toEqual(sent);
    // El mismo id con otro correo no dice de quién era.
    await expect(
      support.cases.contact({ ...letter, id, email: 'otra@example.test' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    for (let i = 1; i < SUPPORT_OPEN_MAX; i++) await support.cases.contact(letter);
    await expect(support.cases.contact(letter)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('pasado su plazo se borra lo resuelto, no lo que espera respuesta', async () => {
    const { support, clock } = await createTestSupport();
    await support.cases.contact(letter);
    await support.cases.contact(letter);
    const [first, second] = (await support.cases.queue()).cases;
    await support.cases.resolve(first!.id, new Date(first!.updatedAt));
    await support.cases.purgeExpired();
    await expect(support.cases.summary(first!.id)).resolves.toBeDefined();
    clock.offsetMs = (CONTACT_KEEP_DAYS + 1) * 86_400_000;
    await support.cases.purgeExpired();
    await expect(support.cases.summary(first!.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(support.cases.summary(second!.id)).resolves.toBeDefined();
  });
});
