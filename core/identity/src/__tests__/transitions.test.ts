/** Estados que se cruzan: dos peticiones a la vez, pasos a medias y decisiones que llegan tarde. */
import { CURRENT_TERMS_VERSION, LumenError, RECOVERY_WAIT_SECONDS } from '@lumen/contracts';
import { recoveries } from '../schema';
import { DEVICE, PHONE, setupIdentity, signUp } from '../testing';
import { VirtualAuthenticator } from './virtual-authenticator';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());
const P = 'castillo-gardeny-1';
const who = async (t: string) => (await env.identity.sessions.authenticate(t))!;
async function verified(username = 'martasoler', phone: string = PHONE.destination) {
  const s = await signUp(env, DEVICE, phone);
  await env.identity.usernames.set(s.account.id, { username, displayName: username });
  const { sessionId } = await env.identity.verification.start(s.account.id);
  await env.identity.verification.complete(s.account.id, sessionId);
  return s;
}

test('menor de edad es definitivo aunque hubiera otra verificación empezada antes', async () => {
  const { account } = await signUp(env);
  const a = await env.identity.verification.start(account.id);
  const b = await env.identity.verification.start(account.id);
  env.verifier.outcome = 'underage';
  await env.identity.verification.complete(account.id, a.sessionId);
  env.verifier.outcome = 'approved';
  await env.identity.verification.complete(account.id, b.sessionId).catch(() => null);
  expect((await env.identity.staff.account(account.id)).verification).toBe('underage');
});
test('si una comprobación posterior dice que es menor, pierde la insignia', async () => {
  const { account } = await verified();
  env.verifier.outcome = 'underage';
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  expect((await env.identity.staff.account(account.id)).verification).toBe('underage');
});
test('con la cuenta congelada, un inicio a medias no abre sesión', async () => {
  const { account, tokens } = await signUp(env);
  await env.identity.secondFactor.enable(account.id, { password: P });
  const { challengeId } = await env.identity.otp.start({ contact: PHONE });
  const step = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device: DEVICE,
  });
  if (step.status !== 'second_factor_required') throw new Error();
  await env.identity.emergency.freeze(await who(tokens.accessToken));
  await expect(env.identity.access.completeSecondFactor(step.pendingId, P)).rejects.toMatchObject({
    code: 'CHALLENGE_EXPIRED',
  });
});
test('terminar una recuperación anula las demás en curso', async () => {
  const { account } = await verified();
  const a = await env.identity.recovery.start('martasoler');
  await env.identity.recovery.verify(a.recoveryId);
  const b = await env.identity.recovery.start('martasoler');
  await env.identity.recovery.verify(b.recoveryId);
  env.clock.advance(RECOVERY_WAIT_SECONDS);
  // Solo hay una en marcha: la última que pasó el selfie. Las de antes ya no abren nada.
  await env.identity.recovery.finish(b.recoveryId, DEVICE);
  const r = await env.identity.recovery
    .finish(a.recoveryId, { name: 'Ladrón', platform: 'web' })
    .catch((e: LumenError) => e.code);
  expect(r).toBe('FORBIDDEN');
  expect(account.id).toBeDefined();
});
test('una recuperación lista caduca', async () => {
  await verified();
  const a = await env.identity.recovery.start('martasoler');
  await env.identity.recovery.verify(a.recoveryId);
  env.clock.advance(365 * 86400);
  await env.identity.retention.purgeExpired();
  expect((await env.identity.recovery.status(a.recoveryId)).status).not.toBe('ready');
});
test('la limpieza borra recuperaciones viejas', async () => {
  await verified();
  await env.identity.recovery.start('martasoler');
  env.clock.advance(365 * 86400);
  await env.identity.retention.purgeExpired();
  expect(await env.identity.ctx.db.select().from(recoveries)).toEqual([]);
});
test('si no se puede avisar al dueño, la espera no empieza a sus espaldas', async () => {
  await verified();
  const { recoveryId } = await env.identity.recovery.start('martasoler');
  const send = jest.spyOn(env.sender, 'send').mockRejectedValue(new LumenError('DELIVERY_FAILED'));
  await env.identity.recovery.verify(recoveryId).catch(() => null);
  send.mockRestore();
  const sent = env.sender.sent.length;
  const again = await env.identity.recovery.verify(recoveryId);
  env.clock.advance(RECOVERY_WAIT_SECONDS);
  const done = await env.identity.recovery.finish(recoveryId, DEVICE).then(
    (r) => r.status,
    (e: LumenError) => e.code,
  );
  expect({ avisos: env.sender.sent.length - sent, again: again.status, done }).not.toMatchObject({
    avisos: 0,
    done: 'authenticated',
  });
});
test('dos «terminar» a la vez dejan cerradas las sesiones de antes', async () => {
  const { tokens } = await verified();
  const { recoveryId } = await env.identity.recovery.start('martasoler');
  await env.identity.recovery.verify(recoveryId);
  env.clock.advance(RECOVERY_WAIT_SECONDS);
  const finish = () => env.identity.recovery.finish(recoveryId, DEVICE);
  const [one] = await Promise.all([finish(), finish()]);
  if (one.status !== 'authenticated') throw new Error('se esperaba sesión');
  expect(await env.identity.sessions.authenticate(tokens.accessToken)).toBeNull();
});
test('pedir muchos códigos a la vez respeta los cinco por hora', async () => {
  const r = await Promise.allSettled(
    Array.from({ length: 12 }, () => env.identity.otp.start({ contact: PHONE })),
  );
  expect(r.filter((x) => x.status === 'fulfilled').length).toBeLessThanOrEqual(5);
});
test('dos altas a la vez con el mismo contacto: la segunda no da un error interno', async () => {
  const start = () =>
    env.identity.otp.start({
      contact: PHONE,
      termsVersion: CURRENT_TERMS_VERSION,
      adultConfirmed: true,
    });
  const a = await start();
  const ca = env.sender.lastCode();
  const b = await start();
  const cb = env.sender.lastCode();
  const r = await Promise.allSettled([
    env.identity.access.verifyCode({ challengeId: a.challengeId, code: ca, device: DEVICE }),
    env.identity.access.verifyCode({ challengeId: b.challengeId, code: cb, device: DEVICE }),
  ]);
  for (const x of r) if (x.status === 'rejected') expect(x.reason).toBeInstanceOf(LumenError);
});
test('dos cuentas no se pueden invitar la una a la otra', async () => {
  const marta = await verified('marta', '+34600000001');
  const jordi = await verified('jordi', '+34600000002');
  await env.identity.invitations.accept(jordi.account.id, 'marta');
  await env.identity.invitations.accept(marta.account.id, 'jordi').catch(() => null);
  const paid = [marta, jordi].map(
    async (s) =>
      (await env.identity.invitations.mine(s.account.id)).invitations[0]?.rewardCents ?? 0,
  );
  expect(await Promise.all(paid)).toEqual([500, 0]);
});
test('registrar una passkey ya registrada da un error de los nuestros', async () => {
  const { account } = await signUp(env);
  const key = new VirtualAuthenticator();
  const add = async () => {
    const o = await env.identity.passkeys.registrationOptions(account.id);
    return env.identity.passkeys.register(account.id, o.challengeId, 'x', key.create(o.options));
  };
  await add();
  await expect(add()).rejects.toBeInstanceOf(LumenError);
});
test('quitar los dos pasos anula un inicio a medias', async () => {
  const { account } = await signUp(env);
  await env.identity.secondFactor.enable(account.id, { password: P });
  const { challengeId } = await env.identity.otp.start({ contact: PHONE });
  const s = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device: DEVICE,
  });
  if (s.status !== 'second_factor_required') throw new Error();
  await env.identity.secondFactor.disable(account.id);
  await expect(env.identity.access.completeSecondFactor(s.pendingId, P)).rejects.toMatchObject({
    code: 'CHALLENGE_EXPIRED',
  });
});
