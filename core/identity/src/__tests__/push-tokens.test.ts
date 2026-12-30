import { pushTokens as table } from '../schema';
import { signUp } from '../testing';
import { freshIdentity } from './env';

const env = freshIdentity();
const token = 'ab'.repeat(32);
const principal = async (phone: string) => {
  const { account, tokens } = await signUp(env, undefined, phone);
  return { me: (await env.identity.sessions.authenticate(tokens.accessToken))!, account };
};

describe('a qué móviles se avisa con la app cerrada (NUC-16)', () => {
  test('un móvil es de la última cuenta que entró, y deja de serlo al cerrar la sesión', async () => {
    const { pushTokens, sessions, retention } = env.identity;
    const marta = await principal('+34600000001');
    const jordi = await principal('+34600000002');
    await pushTokens.register(marta.me, { token, language: 'es' });
    await pushTokens.register(jordi.me, { token, language: 'es' });
    await pushTokens.register(jordi.me, { token, language: 'ca' });
    expect(await pushTokens.targets()).toMatchObject([
      { accountId: jordi.account.id, sessionId: jordi.me.sessionId, token, language: 'ca' },
    ]);
    expect(await pushTokens.targets(marta.me.sessionId)).toEqual([]);

    await sessions.closeAll(jordi.account.id);
    expect(await pushTokens.targets()).toEqual([]);
    await retention.purgeExpired();
    // La dirección no se queda con el historial de la sesión.
    await pushTokens.register(marta.me, { token, language: 'es' });
    expect(await pushTokens.targets()).toHaveLength(1);
  });

  test('un Android recibe los suyos por Google (D-301)', async () => {
    const { pushTokens } = env.identity;
    const { me } = await principal('+34600000005');
    const address = `${'d'.repeat(22)}:APA91b${'x'.repeat(130)}`;
    await pushTokens.register(me, { token: address, via: 'google', language: 'en' });
    expect(await pushTokens.targets(me.sessionId)).toMatchObject([
      { kind: 'google', token: address, language: 'en' },
    ]);
  });

  test('la clave de lo que enseña el aviso se guarda cifrada y se va al cambiar de vía (D-299)', async () => {
    const { pushTokens } = env.identity;
    const { me } = await principal('+34600000004');
    const previewKey = Buffer.alloc(32, 5).toString('base64');
    await pushTokens.register(me, { token, language: 'es', previewKey });
    expect(await pushTokens.targets(me.sessionId)).toMatchObject([{ previewKey }]);
    const [row] = await env.identity.ctx.db.select().from(table);
    expect(row!.previewKey).not.toContain(previewKey);
    // Quien apaga el contenido la deja de mandar.
    await pushTokens.register(me, { token, language: 'es' });
    expect(await pushTokens.targets(me.sessionId)).toMatchObject([{ previewKey: null }]);
  });

  test('un buzón guarda el último aviso para quien tiene su llave, mientras siga la sesión', async () => {
    const { pushTokens, sessions } = env.identity;
    const { me, account } = await principal('+34600000003');
    const { key: old } = await pushTokens.openMailbox(me, { language: 'es' });
    const { key } = await pushTokens.openMailbox(me, { language: 'ca' });
    await expect(pushTokens.mailbox(old)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await pushTokens.mailbox(key)).toMatchObject({ kind: 'mailbox', language: 'ca' });
    const notice = { title: 'LUMEN', body: 'Tens missatges nous', href: '/mensajes' };
    const left = env.clock.now();
    expect(await pushTokens.waiting(me.sessionId, left)).toEqual({ notice: null });
    env.clock.advance(60);
    await pushTokens.leave(me.sessionId, notice);
    const at = env.clock.now();
    // Preguntar dos veces trae lo mismo: la primera respuesta pudo perderse.
    for (let i = 0; i < 2; i += 1)
      expect(await pushTokens.waiting(me.sessionId, left)).toEqual({
        notice: { ...notice, at: at.toISOString() },
      });
    expect(await pushTokens.waiting(me.sessionId, at)).toEqual({ notice: null });

    // Con la cuenta de Apple, la dirección sustituye al buzón.
    await pushTokens.register(me, { token, language: 'ca' });
    expect(await pushTokens.targets(me.sessionId)).toMatchObject([{ kind: 'apple', token }]);
    expect(await pushTokens.waiting(me.sessionId, left)).toEqual({ notice: null });
    const last = await pushTokens.openMailbox(me, { language: 'ca' });
    await sessions.closeAll(account.id);
    await expect(pushTokens.mailbox(last.key)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
