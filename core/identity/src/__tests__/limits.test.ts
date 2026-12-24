import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { CONFIRMATION_TTL_SECONDS } from '../confirmation';
import { IDENTITY_RETENTION_DAYS } from '../retention';
import { OTP_MAX_ATTEMPTS, OTP_MAX_PER_HOUR, OTP_RESEND_SECONDS, OTP_TTL_SECONDS } from '../otp';
import { ACCESS_TTL_SECONDS, REFRESH_RETRY_SECONDS, REFRESH_TTL_SECONDS } from '../sessions';
import { DEVICE, PHONE, setupIdentity, signUp } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

const PASSWORD = 'castillo-gardeny-1';
const DAY = 24 * 3600;
const requestCode = () => env.identity.otp.start({ contact: PHONE });

/** Entra con código en una cuenta con dos pasos y se queda a falta de la contraseña. */
async function pendingLogin() {
  const { account } = await signUp(env);
  await env.identity.secondFactor.enable(account.id, { password: PASSWORD });
  const { challengeId } = await requestCode();
  const step = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device: { name: 'iPad', platform: 'ios' },
  });
  if (step.status !== 'second_factor_required') throw new Error('se esperaban dos pasos');
  return { account, step };
}

test('los límites publicados no cambian sin querer (SEC-09, SEC-12, SEC-32)', () => {
  // Las demás pruebas usan estas constantes: aflojarlas no haría fallar ninguna.
  expect({
    OTP_TTL_SECONDS,
    OTP_RESEND_SECONDS,
    OTP_MAX_ATTEMPTS,
    OTP_MAX_PER_HOUR,
    ACCESS_TTL_SECONDS,
    REFRESH_TTL_SECONDS,
    REFRESH_RETRY_SECONDS,
    CONFIRMATION_TTL_SECONDS,
    IDENTITY_RETENTION_DAYS,
  }).toEqual({
    OTP_TTL_SECONDS: 600,
    OTP_RESEND_SECONDS: 45,
    OTP_MAX_ATTEMPTS: 5,
    OTP_MAX_PER_HOUR: 5,
    ACCESS_TTL_SECONDS: 900,
    REFRESH_TTL_SECONDS: 30 * DAY,
    REFRESH_RETRY_SECONDS: 60,
    CONFIRMATION_TTL_SECONDS: 600,
    IDENTITY_RETENTION_DAYS: {
      otp: 1,
      tokens: 0,
      closedSessions: 90,
      recoveries: 90,
      verifications: 365,
    },
  });
});

describe('contraseña de dos pasos (NUC-04)', () => {
  test('al quinto fallo el inicio a medias muere aunque después se acierte', async () => {
    const { step } = await pendingLogin();
    const invalid = { code: 'INVALID_CREDENTIALS' };
    const finish = (password: string) =>
      env.identity.access.completeSecondFactor(step.pendingId, password);
    for (let i = 0; i < 5; i++) await expect(finish('otra-cosa-12')).rejects.toMatchObject(invalid);
    await expect(finish(PASSWORD)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  test('el cuarto fallo aún deja acertar, y la sesión es del aparato que pidió entrar', async () => {
    const { account, step } = await pendingLogin();
    for (let i = 0; i < 4; i++)
      await env.identity.access.completeSecondFactor(step.pendingId, 'otra-cosa-12').catch(() => 0);
    const done = await env.identity.access.completeSecondFactor(step.pendingId, PASSWORD);
    if (done.status !== 'authenticated') throw new Error('se esperaba sesión');
    expect(done).toMatchObject({ created: false, account: { id: account.id } });
    const me = (await env.identity.sessions.authenticate(done.tokens.accessToken))!;
    const current = (await env.identity.sessions.list(me)).find((s) => s.current);
    expect(current).toMatchObject({ deviceName: 'iPad', platform: 'ios' });
  });

  test('la contraseña se pide como mucho cinco minutos después del código', async () => {
    const { step } = await pendingLogin();
    env.clock.advance(300);
    await expect(
      env.identity.access.completeSecondFactor(step.pendingId, PASSWORD),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  test('cambiar la contraseña anula la anterior; sin pista no se enseña ninguna y quitarla deja entrar solo con código', async () => {
    const { account } = await signUp(env);
    const { secondFactor } = env.identity;
    await secondFactor.enable(account.id, { password: PASSWORD, hint: 'el castillo' });
    await secondFactor.enable(account.id, { password: 'turo-de-la-seu-2' });
    await expect(secondFactor.check(account.id, PASSWORD)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await secondFactor.check(account.id, 'turo-de-la-seu-2');
    expect(await secondFactor.hint(account.id)).toBeNull();
    await secondFactor.disable(account.id);
    expect((await signUp(env)).account.id).toBe(account.id);
  });
});

describe('códigos y sesiones: justo en el límite (SEC-09, SEC-12)', () => {
  test('el código vale en el último segundo y no en el siguiente', async () => {
    const first = await requestCode();
    const firstCode = env.sender.lastCode();
    env.clock.advance(OTP_TTL_SECONDS - 1);
    await env.identity.otp.verify(first.challengeId, firstCode, 'login');
    const second = await requestCode();
    env.clock.advance(OTP_TTL_SECONDS);
    await expect(
      env.identity.otp.verify(second.challengeId, env.sender.lastCode(), 'login'),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  test('el código de un reto no abre otro y el límite por hora es de cada destino', async () => {
    const first = await requestCode();
    const firstCode = env.sender.lastCode();
    let second = await requestCode();
    // Uno de cada millón de veces saldría el mismo código.
    while (env.sender.lastCode() === firstCode) second = await requestCode();
    await expect(
      env.identity.otp.verify(second.challengeId, firstCode, 'login'),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await env.identity.otp.verify(first.challengeId, firstCode, 'login');
    while (await requestCode().catch(() => null));
    await expect(
      env.identity.otp.start({ contact: { channel: 'phone', destination: '+34600000099' } }),
    ).resolves.toBeDefined();
  });

  test('una versión antigua de los Términos no crea la cuenta (NUC-23)', async () => {
    const { challengeId } = await env.identity.otp.start({
      contact: PHONE,
      termsVersion: '2025-01',
      adultConfirmed: true,
    });
    await expect(
      env.identity.access.verifyCode({ challengeId, code: env.sender.lastCode(), device: DEVICE }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    expect(CURRENT_TERMS_VERSION).not.toBe('2025-01');
  });

  test('el refresco caduca a los 30 días y el de una sesión cerrada no la reabre', async () => {
    const a = await signUp(env);
    const b = await signUp(env);
    const me = (await env.identity.sessions.authenticate(a.tokens.accessToken))!;
    await env.identity.sessions.closeOthers(me);
    const refused = { code: 'UNAUTHENTICATED' };
    await expect(env.identity.sessions.refresh(b.tokens.refreshToken)).rejects.toMatchObject(
      refused,
    );
    // Un token de acceso no renueva, ni uno de refresco autentica.
    await expect(env.identity.sessions.refresh(a.tokens.accessToken)).rejects.toMatchObject(
      refused,
    );
    expect(await env.identity.sessions.authenticate(a.tokens.refreshToken)).toBeNull();
    env.clock.advance(REFRESH_TTL_SECONDS);
    await expect(env.identity.sessions.refresh(a.tokens.refreshToken)).rejects.toMatchObject(
      refused,
    );
  });

  test('cerrar las demás sesiones no toca las de otra cuenta', async () => {
    const marta = await signUp(env);
    const adrian = await signUp(env, DEVICE, '+34600000002');
    const me = (await env.identity.sessions.authenticate(marta.tokens.accessToken))!;
    await env.identity.sessions.closeOthers(me);
    await env.identity.sessions.closeAll(me.accountId);
    expect(await env.identity.sessions.authenticate(adrian.tokens.accessToken)).not.toBeNull();
  });
});
