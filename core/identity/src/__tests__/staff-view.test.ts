import { DEVICE, setupIdentity, signUp } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

async function named(username: string, phone: string) {
  const session = await signUp(env, DEVICE, phone);
  await env.identity.usernames.set(session.account.id, { username, displayName: username });
  return session;
}

/** Cuenta cuya verificación ha quedado a la espera de una persona del equipo. */
async function inManualReview() {
  env.verifier.outcome = 'needs_review';
  const { account } = await named('marctort', '+34600000003');
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  return { account, sessionId };
}

describe('vista del personal (TRV-11, TRV-22, SEC-36)', () => {
  test('restringir deja de mostrar la cuenta a los demás; reactivarla la devuelve', async () => {
    const marta = await named('martasoler', '+34600000001');
    const adrian = await named('adrianr', '+34600000002');
    await env.identity.staff.restrict(adrian.account.id);
    expect(await env.identity.directory.profiles([adrian.account.id])).toEqual([]);
    expect(await env.identity.directory.search(marta.account.id, 'adri')).toEqual([]);
    expect(await env.identity.sessions.authenticate(adrian.tokens.accessToken)).not.toBeNull();
    await env.identity.staff.reinstate(adrian.account.id);
    expect(await env.identity.directory.profiles([adrian.account.id])).toHaveLength(1);
  });

  test('cerrar corta sus sesiones y no le deja volver a entrar', async () => {
    const adrian = await named('adrianr', '+34600000002');
    await env.identity.staff.close(adrian.account.id);
    expect(await env.identity.sessions.authenticate(adrian.tokens.accessToken)).toBeNull();
    await expect(env.identity.sessions.open(adrian.account.id, DEVICE)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const [view] = await env.identity.staff.search('adrianr', 'restringidos');
    expect(view).toMatchObject({ username: 'adrianr', status: 'cerrada' });
  });

  test('busca por @usuario o identificador y solo da el contacto si se pide aparte', async () => {
    const marta = await named('martasoler', '+34600000001');
    const [byName] = await env.identity.staff.search('@marta', 'todos');
    expect(byName).not.toHaveProperty('phone');
    expect((await env.identity.staff.search(marta.account.id, 'todos'))[0]?.id).toBe(
      marta.account.id,
    );
    expect(await env.identity.staff.contact(marta.account.id)).toEqual({
      phone: '+34600000001',
      email: null,
    });
  });

  test('la verificación en revisión manual la decide el personal y no se pisa después', async () => {
    const { account, sessionId } = await inManualReview();
    const [review] = await env.identity.staff.kycQueue();
    expect(review).toMatchObject({ sessionId, username: 'marctort', checks: { faceMatch: 0.71 } });
    await env.identity.staff.decideKyc(sessionId, { outcome: 'aprobar' });
    expect(await env.identity.staff.kycQueue()).toEqual([]);
    const again = await env.identity.verification.complete(account.id, sessionId);
    expect(again.verification).toBe('approved');
    await expect(
      env.identity.staff.decideKyc(sessionId, { outcome: 'rechazar' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('pedir nuevas fotos deja la cuenta sin verificar para empezar de nuevo', async () => {
    const { account, sessionId } = await inManualReview();
    await env.identity.staff.decideKyc(sessionId, { outcome: 'nuevas-fotos' });
    expect((await env.identity.staff.account(account.id)).verification).toBe('none');
  });
});
