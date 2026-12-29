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
  test('un código de la web caduca a la media hora, y el nuevo anula el anterior', async () => {
    const { pushTokens } = env.identity;
    const { me } = await principal('+34600000003');
    const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
    const subscription = { endpoint: 'https://web.push.apple.com/abc', keys };
    const claim = (code: string) => pushTokens.claim({ code, subscription, language: 'es' });
    const first = await pushTokens.offer(me);
    const second = await pushTokens.offer(me);
    await expect(claim(first.code)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    env.clock.advance(31 * 60);
    await expect(claim(second.code)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { code } = await pushTokens.offer(me);
    expect(await claim(code)).toMatchObject({ sessionId: me.sessionId, webKeys: keys });
  });
});
