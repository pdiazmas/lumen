import { DEVICE, signUp } from '../testing';
import { buy, freshIdentity, sessionOf } from './env';

const env = freshIdentity();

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

  test('cerrar corta sus sesiones; al volver a entrar, solo una limitada', async () => {
    const adrian = await named('adrianr', '+34600000002');
    await env.identity.staff.close(adrian.account.id);
    expect(await env.identity.sessions.authenticate(adrian.tokens.accessToken)).toBeNull();
    expect(await sessionOf(env, adrian.account.id)).toMatchObject({ closed: true });
    const [view] = await env.identity.staff.search('adrianr', 'restringidos');
    expect(view).toMatchObject({ username: 'adrianr', status: 'cerrada' });
  });

  test('cerrar las sesiones de una cuenta robada la echa de todas, sin restringirla, y se lo dice (MED-11)', async () => {
    const adrian = await named('adrianr', '+34600000002');
    const closed: string[] = [];
    env.identity.sessions.onClosed = (accountId) => closed.push(accountId);
    await env.identity.staff.closeSessions(adrian.account.id);
    expect(closed).toEqual([adrian.account.id]);
    expect(await env.identity.sessions.authenticate(adrian.tokens.accessToken)).toBeNull();
    expect(env.sender.sent.at(-1)).toMatchObject({ template: 'sessions_closed' });
    await expect(env.identity.sessions.open(adrian.account.id, DEVICE)).resolves.toBeTruthy();
    const [view] = await env.identity.staff.search('adrianr', 'todos');
    expect(view).toMatchObject({ status: 'activa' });
  });

  test('a quien no puede entrar en el centro de avisos se le dice por su contacto que le han contestado', async () => {
    const adrian = await named('adrianr', '+34600000002');
    const { staff } = env.identity;
    const before = env.sender.sent.length;
    await staff.tellIfCutOff(adrian.account.id, 'support_answered');
    expect(env.sender.sent).toHaveLength(before);
    await staff.close(adrian.account.id);
    await staff.tellIfCutOff(adrian.account.id, 'appeal_answered');
    expect(env.sender.sent.at(-1)).toMatchObject({ template: 'appeal_answered' });
  });

  test('cerrar una cuenta cancela su suscripción', async () => {
    const adrian = await named('adrianr', '+34600000002');
    await env.identity.plus.subscribe(adrian.account.id, buy('plus'));
    await env.identity.staff.close(adrian.account.id);
    expect(await env.identity.plus.status(adrian.account.id)).toMatchObject({ renewsAt: null });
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

  /** Otra verificación de la misma cuenta, con la primera aún en revisión. */
  const startAnother = async (accountId: string, outcome: 'approved' | 'underage') => {
    env.verifier.outcome = outcome;
    const { sessionId } = await env.identity.verification.start(accountId);
    await env.identity.verification.complete(accountId, sessionId);
  };

  test.each(['approved', 'underage'] as const)(
    'una revisión antigua no cambia un resultado posterior: %s (PER-01)',
    async (later) => {
      const { account, sessionId } = await inManualReview();
      await startAnother(account.id, later);
      expect(await env.identity.staff.kycQueue()).toEqual([]);
      expect(await env.identity.staff.kycStats()).toEqual({ pending: 0, oldest: null });
      expect(await env.identity.staff.kycOpen(account.id)).toEqual([]);
      for (const outcome of ['aprobar', 'rechazar'] as const)
        await env.identity.staff.decideKyc(sessionId, { outcome }).catch(() => undefined);
      expect((await env.identity.staff.account(account.id)).verification).toBe(later);
    },
  );

  test('no se aprueba a quien el proveedor da por menor, y cada revisión justifica su acceso', async () => {
    const { account, sessionId } = await inManualReview();
    expect(await env.identity.staff.kycOpen(account.id)).toEqual([sessionId]);
    expect((await env.identity.staff.kycStats()).pending).toBe(1);
    expect(await env.identity.staff.kycReview(sessionId)).toMatchObject({ accountId: account.id });
    const checks = await env.verifier.checks();
    env.verifier.checks = () => Promise.resolve({ ...checks, adult: false });
    await expect(
      env.identity.staff.decideKyc(sessionId, { outcome: 'aprobar' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await env.identity.staff.account(account.id)).verification).toBe('pending');
  });
});
