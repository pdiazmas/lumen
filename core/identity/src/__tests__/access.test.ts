import { CURRENT_TERMS_VERSION, LumenError } from '@lumen/contracts';
import { hashPassword } from '@lumen/crypto';
import { OTP_MAX_ATTEMPTS, OTP_MAX_PER_HOUR, OTP_TTL_SECONDS } from '../otp';
import { secondFactors } from '../schema';
import { DEVICE, PHONE, signUp } from '../testing';
import { freshIdentity } from './env';

const env = freshIdentity();

const signUpRequest = { contact: PHONE, termsVersion: CURRENT_TERMS_VERSION, adultConfirmed: true };

const register = () => signUp(env);

const rejectsWith = (promise: Promise<unknown>, code: LumenError['code']) =>
  expect(promise).rejects.toMatchObject({ code } satisfies Partial<LumenError>);

describe('registro con código (NUC-01)', () => {
  test('crea la cuenta y abre sesión', async () => {
    const result = await register();
    expect(result.created).toBe(true);
    expect(result.account).toMatchObject({
      username: null,
      status: 'active',
      secondFactor: false,
      passkeys: 0,
    });
    expect(await env.identity.sessions.authenticate(result.tokens.accessToken)).toMatchObject({
      accountId: result.account.id,
    });
  });

  test('envía un código de seis cifras al destino', async () => {
    await env.identity.otp.start(signUpRequest);
    expect(env.sender.sent[0]!.address).toBe(PHONE.destination);
    expect(env.sender.lastCode()).toMatch(/^\d{6}$/);
  });

  test('probar muchos códigos a la vez no da más intentos', async () => {
    const { challengeId } = await env.identity.otp.start(signUpRequest);
    const code = env.sender.lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    const tries = Array.from({ length: OTP_MAX_ATTEMPTS + 3 }, () =>
      env.identity.otp.verify(challengeId, wrong, 'login'),
    );
    await Promise.allSettled(tries);
    await rejectsWith(env.identity.otp.verify(challengeId, code, 'login'), 'CHALLENGE_EXPIRED');
  });

  test('un mismo código abre una sola sesión aunque llegue dos veces a la vez', async () => {
    const { challengeId } = await env.identity.otp.start(signUpRequest);
    const code = env.sender.lastCode();
    const results = await Promise.allSettled([
      env.identity.otp.verify(challengeId, code, 'login'),
      env.identity.otp.verify(challengeId, code, 'login'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  test('si el mensaje no sale se dice, y no gasta un código de esa hora', async () => {
    const send = jest
      .spyOn(env.sender, 'send')
      .mockRejectedValue(new LumenError('DELIVERY_FAILED'));
    for (let i = 0; i < OTP_MAX_PER_HOUR; i++)
      await rejectsWith(env.identity.otp.start(signUpRequest), 'DELIVERY_FAILED');
    send.mockRestore();
    await expect(env.identity.otp.start(signUpRequest)).resolves.toBeDefined();
  });

  test('entrar con un contacto sin cuenta avisa de que no la tiene y no la crea', async () => {
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    await rejectsWith(
      env.identity.access.verifyCode({ challengeId, code: env.sender.lastCode(), device: DEVICE }),
      'ACCOUNT_NOT_FOUND',
    );
  });

  test('sin confirmar la mayoría de edad no hay cuenta', async () => {
    const { challengeId } = await env.identity.otp.start({
      contact: PHONE,
      termsVersion: signUpRequest.termsVersion,
    });
    await rejectsWith(
      env.identity.access.verifyCode({ challengeId, code: env.sender.lastCode(), device: DEVICE }),
      'VALIDATION_FAILED',
    );
  });

  test('una segunda vez con el mismo teléfono entra en la cuenta existente', async () => {
    const first = await register();
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    const second = await env.identity.access.verifyCode({
      challengeId,
      code: env.sender.lastCode(),
      device: DEVICE,
    });
    expect(second).toMatchObject({
      status: 'authenticated',
      created: false,
      account: { id: first.account.id },
    });
  });

  test('el código no se puede reutilizar', async () => {
    const { challengeId } = await env.identity.otp.start(signUpRequest);
    const code = env.sender.lastCode();
    await env.identity.access.verifyCode({ challengeId, code, device: DEVICE });
    await rejectsWith(
      env.identity.access.verifyCode({ challengeId, code, device: DEVICE }),
      'CHALLENGE_EXPIRED',
    );
  });

  test('el código caduca a los diez minutos', async () => {
    const { challengeId } = await env.identity.otp.start(signUpRequest);
    env.clock.advance(OTP_TTL_SECONDS + 1);
    await rejectsWith(
      env.identity.access.verifyCode({ challengeId, code: env.sender.lastCode(), device: DEVICE }),
      'CHALLENGE_EXPIRED',
    );
  });

  test('tras cinco fallos el reto deja de valer aunque el código sea correcto', async () => {
    const { challengeId } = await env.identity.otp.start(signUpRequest);
    const code = env.sender.lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await rejectsWith(
        env.identity.otp.verify(challengeId, wrong, 'login'),
        'INVALID_CREDENTIALS',
      );
    }
    await rejectsWith(env.identity.otp.verify(challengeId, code, 'login'), 'CHALLENGE_EXPIRED');
  });

  test('limita los códigos por destino y hora', async () => {
    for (let i = 0; i < OTP_MAX_PER_HOUR; i++) {
      await env.identity.otp.start(signUpRequest);
      env.clock.advance(60);
    }
    // Lo que falta para que el primero cumpla una hora.
    await expect(env.identity.otp.start(signUpRequest)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfter: 3600 - OTP_MAX_PER_HOUR * 60,
    });
    env.clock.advance(3600 - OTP_MAX_PER_HOUR * 60 + 1);
    await expect(env.identity.otp.start(signUpRequest)).resolves.toBeDefined();
  });

  test('una app con otras condiciones de uso se entera antes de gastar un código (VER-06)', async () => {
    const send = jest.spyOn(env.sender, 'send');
    await rejectsWith(
      env.identity.otp.start({ ...signUpRequest, termsVersion: '2020-01' }),
      'APP_OUTDATED',
    );
    expect(send).not.toHaveBeenCalled();
  });
});

describe('nombre de usuario (NUC-02)', () => {
  test('reserva el nombre y lo rechaza para otros', async () => {
    const { account } = await register();
    expect(await env.identity.usernames.isAvailable('marta.lleida')).toBe(true);
    await env.identity.usernames.set(account.id, {
      username: 'marta.lleida',
      displayName: 'Marta',
    });
    expect(await env.identity.usernames.isAvailable('marta.lleida')).toBe(false);
    // A su dueña le sigue valiendo: así puede cambiar solo el nombre visible.
    expect(await env.identity.usernames.isAvailable('marta.lleida', account.id)).toBe(true);
    const other = await signUp(env, DEVICE, '+34600000098');
    await rejectsWith(
      env.identity.usernames.set(other.account.id, {
        username: 'marta.lleida',
        displayName: 'Otra',
      }),
      'USERNAME_TAKEN',
    );
  });

  test.each(['ab', 'lumen', 'lumen.oficial', 'soporte', '.marta', 'marta..ll', 'Marta!'])(
    'rechaza «%s»',
    async (name) => {
      expect(await env.identity.usernames.isAvailable(name)).toBe(false);
    },
  );
});

describe('verificación en dos pasos (NUC-04)', () => {
  test('una contraseña de antes sigue valiendo, y al acertarla se guarda como las de hoy (PEQ-02)', async () => {
    const { account } = await register();
    const { secondFactor } = env.identity;
    const stored = async () =>
      (await env.identity.ctx.db.select().from(secondFactors))[0]!.passwordHash;
    await secondFactor.enable(account.id, { password: 'castillo-gardeny-1' });
    const old = hashPassword('castillo-gardeny-1');
    await env.identity.ctx.db.update(secondFactors).set({ passwordHash: old });
    await rejectsWith(secondFactor.check(account.id, 'otra-cosa-12'), 'INVALID_CREDENTIALS');
    expect(await stored()).toBe(old);
    await secondFactor.check(account.id, 'castillo-gardeny-1');
    expect(await stored()).toContain('m=65536');
    await secondFactor.check(account.id, 'castillo-gardeny-1');
  });

  test('pide la contraseña al entrar con código y la comprueba', async () => {
    const { account } = await register();
    await env.identity.secondFactor.enable(account.id, {
      password: 'castillo-gardeny-1',
      hint: 'el castillo',
    });

    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    const step = await env.identity.access.verifyCode({
      challengeId,
      code: env.sender.lastCode(),
      device: DEVICE,
    });
    expect(step).toMatchObject({ status: 'second_factor_required', hint: 'el castillo' });
    if (step.status !== 'second_factor_required') return;

    await rejectsWith(
      env.identity.access.completeSecondFactor(step.pendingId, 'otra-cosa-12'),
      'INVALID_CREDENTIALS',
    );
    // Sin sitio para comprobarla no se gasta intento (RES-06).
    const busy = jest
      .spyOn(env.identity.secondFactor, 'check')
      .mockRejectedValue(Object.assign(new Error('llena'), { code: 'PASSWORDS_BUSY' }));
    for (let i = 0; i < 6; i += 1)
      await expect(
        env.identity.access.completeSecondFactor(step.pendingId, 'castillo-gardeny-1'),
      ).rejects.toMatchObject({ code: 'PASSWORDS_BUSY' });
    busy.mockRestore();
    const done = await env.identity.access.completeSecondFactor(
      step.pendingId,
      'castillo-gardeny-1',
    );
    expect(done).toMatchObject({ status: 'authenticated', account: { secondFactor: true } });
    await rejectsWith(
      env.identity.access.completeSecondFactor(step.pendingId, 'castillo-gardeny-1'),
      'CHALLENGE_EXPIRED',
    );
  });
});

describe('la cuenta de quien revisa la app en las tiendas (D-298)', () => {
  const email = 'revision@lumen.example';
  const review = freshIdentity({ reviewer: { email, code: '135790' } });
  const contact = { channel: 'email', destination: email } as const;
  const enter = (challengeId: string, code: string) =>
    review.identity.access.verifyCode({ challengeId, code, device: DEVICE });

  test('entra con su código fijo, sin enviar nada y con los intentos contados', async () => {
    const { challengeId } = await review.identity.otp.start({ ...signUpRequest, contact });
    expect(review.sender.sent).toEqual([]);
    expect(await enter(challengeId, '135790')).toMatchObject({ status: 'authenticated' });
    const again = await review.identity.otp.start({ contact });
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++)
      await rejectsWith(enter(again.challengeId, '000000'), 'INVALID_CREDENTIALS');
    await rejectsWith(enter(again.challengeId, '135790'), 'CHALLENGE_EXPIRED');
  });

  test('ese código no abre ninguna otra cuenta', async () => {
    const { challengeId } = await review.identity.otp.start(signUpRequest);
    expect(review.sender.sent).toHaveLength(1);
    if (review.sender.lastCode() !== '135790')
      await rejectsWith(enter(challengeId, '135790'), 'INVALID_CREDENTIALS');
  });
});
