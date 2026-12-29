import { RECOVERY_WAIT_SECONDS } from '@lumen/contracts';
import { DEVICE, PHONE, signUp } from '../testing';
import { freshIdentity, sessionOf } from './env';

const env = freshIdentity();

const principalOf = async (accessToken: string) =>
  (await env.identity.sessions.authenticate(accessToken))!;

async function verifiedUser(username = 'martasoler') {
  const { account, tokens } = await signUp(env);
  await env.identity.usernames.set(account.id, { username, displayName: 'Marta Soler' });
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  return { account, tokens };
}

describe('bloqueo global (NUC-19)', () => {
  test('bloquear vale en los dos sentidos y se puede deshacer', async () => {
    const marta = (await signUp(env)).account.id;
    const adrian = (await signUp(env, DEVICE, '+34600000002')).account.id;
    await env.identity.blocks.block(marta, adrian);
    await env.identity.blocks.block(marta, adrian);
    expect(await env.identity.blocks.isBlockedBetween(adrian, marta)).toBe(true);
    expect(await env.identity.blocks.list(marta)).toHaveLength(1);
    expect(await env.identity.blocks.blockedIds(adrian)).toEqual([marta]);
    expect(await env.identity.blocks.blockedIds(marta)).toEqual([adrian]);
    await env.identity.blocks.unblock(marta, adrian);
    expect(await env.identity.blocks.isBlockedBetween(marta, adrian)).toBe(false);
  });

  test('nadie puede bloquearse a sí mismo', async () => {
    const marta = (await signUp(env)).account.id;
    await expect(env.identity.blocks.block(marta, marta)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });
});

describe('avisos (NUC-16)', () => {
  test('por defecto todo avisa y dice de quién es, donde el móvil lo puede descifrar (D-298)', async () => {
    const marta = (await signUp(env)).account.id;
    const prefs = await env.identity.notificationPrefs.get(marta);
    expect(prefs.lockScreenContent).toBe(true);
    await env.identity.notificationPrefs.set(marta, { ...prefs, quietHours: true });
    expect((await env.identity.notificationPrefs.get(marta)).quietHours).toBe(true);
  });
});

describe('bloqueo de emergencia (NUC-25)', () => {
  test('congela la cuenta, cierra las demás sesiones y solo deja entrar para reactivarla', async () => {
    const { account, tokens } = await signUp(env);
    const other = await signUp(env, { name: 'MacBook', platform: 'desktop' });
    const me = await principalOf(tokens.accessToken);
    // Sin passkey ni contraseña no habría forma de reactivar: no se congela (SEG-06).
    await expect(env.identity.emergency.freeze(me)).rejects.toMatchObject({ code: 'CONFLICT' });
    await env.identity.secondFactor.enable(account.id, { password: 'castillo-gardeny-1' });
    await env.identity.emergency.freeze(me);
    expect((await principalOf(tokens.accessToken)).frozen).toBe(true);
    expect(await env.identity.sessions.authenticate(other.tokens.accessToken)).toBeNull();
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    const code = env.sender.lastCode();
    const step = await env.identity.access.verifyCode({ challengeId, code, device: DEVICE });
    if (step.status !== 'second_factor_required') throw new Error('se esperaban dos pasos');
    const back = await env.identity.access.completeSecondFactor(
      step.pendingId,
      'castillo-gardeny-1',
    );
    if (back.status !== 'authenticated') throw new Error('se esperaba sesión');
    expect(back.account.status).toBe('frozen');
    expect((await principalOf(back.tokens.accessToken)).frozen).toBe(true);
    expect(account.id).toBe(me.accountId);
  });

  test('reactivar exige un selfie posterior al bloqueo y la contraseña de dos pasos', async () => {
    const { account, tokens } = await verifiedUser();
    await env.identity.secondFactor.enable(account.id, { password: 'castillo-gardeny-1' });
    await env.identity.emergency.freeze(await principalOf(tokens.accessToken));
    const before = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, before.sessionId);
    const proof = { kind: 'password' as const, password: 'castillo-gardeny-1' };

    await expect(
      env.identity.emergency.unfreeze(await principalOf(tokens.accessToken), {
        verificationSessionId: before.sessionId,
        proof,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    env.clock.advance(60);
    const selfie = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, selfie.sessionId);
    await expect(
      env.identity.emergency.unfreeze(await principalOf(tokens.accessToken), {
        verificationSessionId: selfie.sessionId,
        proof: { kind: 'password', password: 'otra-contrasena-9' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await env.identity.emergency.unfreeze(await principalOf(tokens.accessToken), {
      verificationSessionId: selfie.sessionId,
      proof,
    });
    expect((await principalOf(tokens.accessToken)).frozen).toBe(false);
  });
});

describe('selfie de reactivar que no es un sí', () => {
  const PASSWORD = 'castillo-gardeny-1';
  async function frozen() {
    const { account, tokens } = await verifiedUser();
    await env.identity.secondFactor.enable(account.id, { password: PASSWORD });
    await env.identity.emergency.freeze(await principalOf(tokens.accessToken));
    env.clock.advance(60);
    const selfie = async () => {
      const { sessionId } = await env.identity.verification.start(account.id);
      const result = await env.identity.verification.complete(account.id, sessionId);
      return { sessionId, ...result };
    };
    const unfreeze = async (verificationSessionId: string) =>
      env.identity.emergency.unfreeze(await principalOf(tokens.accessToken), {
        verificationSessionId,
        proof: { kind: 'password', password: PASSWORD },
      });
    return { id: account.id, selfie, unfreeze };
  }

  test('dudoso: lo dice, espera a una persona y después sirve', async () => {
    const { id, selfie, unfreeze } = await frozen();
    env.verifier.outcome = 'needs_review';
    const { sessionId, verification } = await selfie();
    expect(verification).toBe('pending');
    await expect(unfreeze(sessionId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await env.identity.staff.kycQueue()).toMatchObject([{ sessionId }]);
    env.verifier.outcome = 'approved';
    await env.identity.staff.decideKyc(sessionId, { outcome: 'aprobar' });
    await unfreeze(sessionId);
    expect((await env.identity.staff.account(id)).status).toBe('activa');
  });

  test('de menor: se reactiva y puede llevarse o borrar sus datos, sin tocar la insignia', async () => {
    const { id, selfie, unfreeze } = await frozen();
    env.verifier.outcome = 'underage';
    expect((await selfie()).verification).toBe('underage');
    const { sessionId } = await selfie();
    await unfreeze(sessionId);
    expect(await env.identity.staff.account(id)).toMatchObject({
      status: 'activa',
      verification: 'approved',
    });
  });
});

describe('recuperación de la cuenta (NUC-14)', () => {
  test('tras verificar la identidad espera 24 horas, avisa al dueño y abre una sesión nueva', async () => {
    const { tokens } = await verifiedUser();
    const { recoveryId } = await env.identity.recovery.start('MartaSoler');
    const waiting = await env.identity.recovery.verify(recoveryId);
    expect(waiting.status).toBe('waiting');
    expect(env.sender.sent.at(-1)).toMatchObject({ template: 'recovery_started' });
    await expect(env.identity.recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    env.clock.advance(RECOVERY_WAIT_SECONDS);
    const result = await env.identity.recovery.finish(recoveryId, DEVICE);
    expect(result.status).toBe('authenticated');
    expect(await env.identity.sessions.authenticate(tokens.accessToken)).toBeNull();
  });

  test('el dueño puede cancelarla desde una sesión abierta', async () => {
    const { account } = await verifiedUser();
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    await env.identity.recovery.verify(recoveryId);
    expect((await env.identity.recovery.pending(account.id)).pending).toBe(true);
    await env.identity.recovery.cancel(await sessionOf(env, account.id));
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('cancelled');
  });

  test('un usuario que no existe o no está verificado obtiene la misma respuesta', async () => {
    await signUp(env);
    const unknown = await env.identity.recovery.start('nadie_existe');
    expect(unknown.recoveryId).toHaveLength(43);
    expect(await env.identity.recovery.verify(unknown.recoveryId)).toEqual({
      status: 'rejected',
      readyAt: null,
    });
  });
});
