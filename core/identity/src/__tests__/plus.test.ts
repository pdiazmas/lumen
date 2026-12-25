import { signUp } from '../testing';
import { buy, freshIdentity, namedAccount } from './env';

const DAY = 86_400;
const env = freshIdentity();
const person = (username: string, phone: string) => namedAccount(env, username, phone);

describe('LUMEN Plus (NUC-21)', () => {
  test('el primer mes es gratis una sola vez y la tienda confirma cada compra', async () => {
    const { account } = await signUp(env);
    const { plus } = env.identity;
    expect(await plus.status(account.id)).toMatchObject({ tier: 'gratis', trialAvailable: true });

    await expect(
      plus.subscribe(account.id, { ...buy('plus'), purchase: { platform: 'ios', receipt: 'x' } }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      plus.subscribe(account.id, {
        tier: 'total',
        purchase: buy('plus').purchase,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const started = await plus.subscribe(account.id, buy('plus'));
    expect(started).toMatchObject({ tier: 'plus', trial: true, endsAt: null });
    expect(await plus.tiers([account.id])).toEqual({ [account.id]: 'plus' });

    const cancelled = await plus.cancel(account.id);
    expect(cancelled).toMatchObject({ tier: 'plus', renewsAt: null, endsAt: started.renewsAt });
    env.clock.advance(31 * DAY);
    expect(await plus.status(account.id)).toMatchObject({ tier: 'gratis', trialAvailable: false });
    expect(await plus.tiers([account.id])).toEqual({});

    const again = await plus.subscribe(account.id, buy('total'));
    expect(again).toMatchObject({ tier: 'total', trial: false });
  });

  test('un menor no puede suscribirse, porque todo lo que da es de Citas', async () => {
    const { account } = await signUp(env);
    env.verifier.outcome = 'underage';
    const { sessionId } = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, sessionId);
    await expect(env.identity.plus.subscribe(account.id, buy('plus'))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  test('sin cancelar se renueva cada 30 días y cambiar de nivel mantiene la fecha', async () => {
    const { account } = await signUp(env);
    const first = await env.identity.plus.subscribe(account.id, buy('plus'));
    env.clock.advance(45 * DAY);
    const later = await env.identity.plus.status(account.id);
    expect(new Date(later.renewsAt!).getTime() - new Date(first.renewsAt!).getTime()).toBe(
      30 * DAY * 1000,
    );
    const upgraded = await env.identity.plus.subscribe(account.id, buy('total'));
    expect(upgraded).toMatchObject({ tier: 'total', renewsAt: later.renewsAt, trial: false });
  });
});

describe('invitaciones (TRV-13)', () => {
  test('nadie cuenta como invitado de quien llegó después, ni en círculo (NEG7-05)', async () => {
    const marta = await person('marta', '+34600000101');
    const jordi = await person('jordi', '+34600000102');
    const aina = await person('aina', '+34600000103');
    const { accept, mine } = {
      accept: (id: string, code: string) => env.identity.invitations.accept(id, code),
      mine: async (id: string) => (await env.identity.invitations.mine(id)).invitations,
    };
    await accept(jordi, 'marta');
    await accept(aina, 'jordi');
    for (const newer of ['aina', 'jordi'])
      await expect(accept(marta, newer)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await mine(marta)).toHaveLength(1);
    expect(await mine(aina)).toEqual([]);
  });

  test('el enlace enviado vale tras cambiar de @usuario', async () => {
    const marta = await person('marta', '+34600000401');
    const jordi = await person('jordi', '+34600000402');
    await env.identity.usernames.set(marta, { username: 'martavila', displayName: 'Marta' });
    await env.identity.invitations.accept(jordi, 'marta');
    expect((await env.identity.invitations.mine(marta)).invitations).toHaveLength(1);
  });

  test('cuenta a quien se registra con tu código y paga al verificarse', async () => {
    const marta = await person('marta', '+34600000101');
    const jordi = await person('jordi', '+34600000102');
    const aina = await person('aina', '+34600000103');
    await env.identity.invitations.accept(jordi, 'marta');
    env.clock.advance(60);
    await env.identity.invitations.accept(aina, 'marta');
    await expect(env.identity.invitations.accept(aina, 'jordi')).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const { sessionId } = await env.identity.verification.start(jordi);
    await env.identity.verification.complete(jordi, sessionId);

    const mine = await env.identity.invitations.mine(marta);
    expect(mine.code).toBe('marta');
    expect(mine.invitations.map((i) => [i.profile.username, i.status, i.rewardCents])).toEqual([
      ['aina', 'pendiente', 0],
      ['jordi', 'verificada', 500],
    ]);
  });

  test('no vale tu propio código, uno que no existe ni pasados 7 días', async () => {
    const marta = await person('marta', '+34600000201');
    const hugo = await person('hugo', '+34600000202');
    const invalid = { code: 'VALIDATION_FAILED' };
    await expect(env.identity.invitations.accept(marta, 'marta')).rejects.toMatchObject(invalid);
    await expect(env.identity.invitations.accept(hugo, 'nadie')).rejects.toMatchObject(invalid);
    env.clock.advance(8 * DAY);
    await expect(env.identity.invitations.accept(hugo, 'marta')).rejects.toMatchObject(invalid);
  });
});
