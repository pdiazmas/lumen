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
});
