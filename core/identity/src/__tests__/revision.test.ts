import { DEVICE, PHONE, signUp } from '../testing';
import { buy, freshIdentity, minor, sessionOf } from './env';

const env = freshIdentity();

/** Una verificación que ha quedado a la espera de una persona del equipo. */
async function inReview() {
  env.verifier.outcome = 'needs_review';
  const { account } = await signUp(env);
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  return { id: account.id, sessionId };
}

const reviews = async (accountId: string) =>
  (await env.identity.center.notices!(await sessionOf(env, accountId))).filter(
    ({ kind }) => kind === 'seguridad.verificacion',
  );

test.each([
  ['aprobar', 'approved'],
  ['rechazar', 'rejected'],
  ['nuevas-fotos', 'rejected'],
] as const)('lo que decide el equipo llega como aviso: %s (USO-26)', async (outcome, detail) => {
  const { id, sessionId } = await inReview();
  expect(await reviews(id)).toEqual([]);
  await env.identity.staff.decideKyc(sessionId, { outcome });
  expect(await reviews(id)).toMatchObject([{ topic: 'seguridad', detail }]);
});

test('si después lo aprueba el proveedor, el rechazo del equipo deja de avisarse (APA8-05)', async () => {
  const { id, sessionId } = await inReview();
  await env.identity.staff.decideKyc(sessionId, { outcome: 'rechazar' });
  env.clock.advance(60);
  env.verifier.outcome = 'approved';
  const again = await env.identity.verification.start(id);
  await env.identity.verification.complete(id, again.sessionId);
  expect(await reviews(id)).toEqual([]);
});

test('si el equipo decide mientras contesta el proveedor, vale lo del equipo (APA8-07)', async () => {
  const { id, sessionId } = await inReview();
  const result = env.verifier.result.bind(env.verifier);
  const slow = jest.spyOn(env.verifier, 'result').mockImplementationOnce(async () => {
    const answer = await result();
    await env.identity.staff.decideKyc(sessionId, { outcome: 'rechazar' });
    return answer;
  });
  await expect(env.identity.verification.complete(id, sessionId)).resolves.toEqual({
    verification: 'rejected',
  });
  expect((await env.identity.staff.account(id)).verification).toBe('rejected');
  slow.mockRestore();
});

test('las cuentas de menores salen en la lista del equipo hasta que se cierran', async () => {
  const { account } = await signUp(env);
  expect(await env.identity.staff.underage()).toEqual([]);
  env.verifier.outcome = 'underage';
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  expect(await env.identity.staff.underage()).toEqual([
    { accountId: account.id, since: expect.any(Date) },
  ]);
  expect(await env.identity.staff.verificationHistory(account.id)).toMatchObject([
    { status: 'underage' },
  ]);
  await env.identity.staff.close(account.id);
  expect(await env.identity.staff.underage()).toEqual([]);
});

test('rechazar en revisión un documento de alguien menor lo deja como menor (ESP9-04)', async () => {
  const { account } = await signUp(env);
  await env.identity.plus.subscribe(account.id, buy('plus'));
  env.verifier.outcome = 'needs_review';
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  env.verifier.outcome = 'underage';
  await env.identity.staff.decideKyc(sessionId, { outcome: 'rechazar' });
  expect((await env.identity.staff.account(account.id)).verification).toBe('underage');
  expect(await env.identity.staff.underage()).toMatchObject([{ accountId: account.id }]);
  expect(await env.identity.plus.status(account.id)).toMatchObject({ renewsAt: null });
  await expect(env.identity.verification.start(account.id)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  const again = await env.identity.verification.complete(account.id, sessionId);
  expect(again.verification).toBe('underage');
});

test('corregir un «menor» de una cuenta cerrada no le dice que ya puede repetir', async () => {
  const account = await minor(env);
  await env.identity.staff.close(account.id);
  const before = env.sender.sent.length;
  await env.identity.staff.clearUnderage(account.id);
  expect(env.sender.sent).toHaveLength(before);
  expect(await env.identity.staff.accountIfAny(account.id)).toMatchObject({ verification: 'none' });
});

test('con la insignia conseguida, la que esperaba a alguien ya no se guarda (NEG7-01)', async () => {
  const { account } = await signUp(env);
  const { start, complete } = {
    start: async () => (await env.identity.verification.start(account.id)).sessionId,
    complete: (id: string) => env.identity.verification.complete(account.id, id),
  };
  const [first, second] = [await start(), await start()];
  env.verifier.outcome = 'needs_review';
  await complete(first);
  env.verifier.outcome = 'approved';
  await complete(second);
  await expect(complete(first)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect((await env.identity.staff.account(account.id)).verification).toBe('approved');
});

test('a quien resulta ser menor no se le sigue renovando Plus (NEG7-04)', async () => {
  const { account } = await signUp(env);
  await env.identity.plus.subscribe(account.id, buy('plus'));
  expect(await env.identity.plus.forStaff(account.id)).toMatchObject({ tier: 'plus', trial: true });
  env.verifier.outcome = 'underage';
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  expect(await env.identity.plus.status(account.id)).toMatchObject({ renewsAt: null });
});

test('tras un código correcto se dice el @usuario, para poder recuperarla (PER6-01)', async () => {
  const { account } = await signUp(env);
  await env.identity.usernames.set(account.id, { username: 'marta', displayName: 'Marta' });
  await env.identity.secondFactor.enable(account.id, { password: 'castillo-gardeny-1' });
  const { challengeId } = await env.identity.otp.start({ contact: PHONE });
  const code = env.sender.lastCode();
  expect(await env.identity.access.verifyCode({ challengeId, code, device: DEVICE })).toMatchObject(
    { status: 'second_factor_required', username: 'marta' },
  );
});
