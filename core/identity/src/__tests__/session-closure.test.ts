import { RECOVERY_WAIT_SECONDS } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { accounts } from '../schema';
import { REFRESH_TTL_SECONDS } from '../sessions';
import { DEVICE, PHONE, signUp } from '../testing';
import { freshIdentity } from './env';

const env = freshIdentity();

const refused = { code: 'UNAUTHENTICATED' };

describe('qué sesiones quedan abiertas (SEC-09, NUC-14, TRV-22)', () => {
  test('terminar la recuperación cierra las sesiones anteriores, también para renovar', async () => {
    const { account, tokens } = await signUp(env);
    await env.identity.usernames.set(account.id, {
      username: 'martasoler',
      displayName: 'Marta Soler',
    });
    const { sessionId } = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, sessionId);
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    await env.identity.recovery.verify(recoveryId);
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    // El token de acceso ya habría caducado tras 24 h: lo que cuenta es la sesión y su refresco.
    const { refreshToken } = await env.identity.sessions.refresh(tokens.refreshToken);
    const result = await env.identity.recovery.finish(recoveryId, DEVICE);
    if (result.status !== 'authenticated') throw new Error('se esperaba sesión');
    await expect(env.identity.sessions.refresh(refreshToken)).rejects.toMatchObject(refused);
    const me = (await env.identity.sessions.authenticate(result.tokens.accessToken))!;
    expect(await env.identity.sessions.openIds(account.id)).toEqual([me.sessionId]);
  });

  test('una sesión que siga abierta en una cuenta cerrada lo dice, para que solo abra lo permitido', async () => {
    const { account, tokens } = await signUp(env);
    // Una sesión que se abra a la vez que el cierre se queda sin revocar: la para la moderación.
    await env.identity.ctx.db
      .update(accounts)
      .set({ moderation: 'cerrada' })
      .where(eq(accounts.id, account.id));
    expect(await env.identity.sessions.openIds(account.id)).toHaveLength(1);
    expect(await env.identity.sessions.authenticate(tokens.accessToken)).toMatchObject({
      closed: true,
    });
  });

  test('cerrar se avisa una vez; borrada la cuenta, con ese contacto no se abre otra en un año', async () => {
    const { account } = await signUp(env);
    await env.identity.staff.close(account.id);
    const again = await signUp(env);
    expect(again.account).toMatchObject({ id: account.id, status: 'closed' });
    // La moderación lo repite al recalcular: ni otro aviso ni sesiones cortadas.
    await env.identity.staff.close(account.id);
    expect(env.sender.sent.filter((m) => m.template === 'account_closed')).toHaveLength(1);
    expect(await env.identity.sessions.openIds(account.id)).toHaveLength(1);
    await env.identity.privacy.deleteAccount(account.id);
    await expect(signUp(env)).rejects.toMatchObject({ code: 'ACCOUNT_CLOSED' });
    env.clock.advance(366 * 24 * 3600);
    await env.identity.retention.purgeExpired();
    expect((await signUp(env)).created).toBe(true);
  });

  test('la limpieza no cierra una sesión que aún se puede renovar (SEC-32)', async () => {
    const { account, tokens } = await signUp(env);
    env.clock.advance(REFRESH_TTL_SECONDS - 1);
    await env.identity.retention.purgeExpired();
    expect(await env.identity.sessions.openIds(account.id)).toHaveLength(1);
    await expect(env.identity.sessions.refresh(tokens.refreshToken)).resolves.toBeDefined();
  });

  test('reabrir una cuenta deja entrar otra vez, sin revivir las sesiones cerradas', async () => {
    const { account, tokens } = await signUp(env);
    await env.identity.staff.close(account.id);
    await env.identity.staff.reinstate(account.id);
    expect(await env.identity.sessions.authenticate(tokens.accessToken)).toBeNull();
    await expect(env.identity.sessions.refresh(tokens.refreshToken)).rejects.toMatchObject(refused);
    expect((await signUp(env)).account.id).toBe(account.id);
  });

  test('una cuenta restringida sigue pudiendo entrar', async () => {
    const { account } = await signUp(env);
    await env.identity.staff.restrict(account.id);
    expect((await signUp(env)).account.id).toBe(account.id);
  });

  test('reactivar deja entrar de nuevo con código', async () => {
    const { account, tokens } = await signUp(env);
    const password = 'castillo-gardeny-1';
    await env.identity.secondFactor.enable(account.id, { password });
    await env.identity.emergency.freeze(
      (await env.identity.sessions.authenticate(tokens.accessToken))!,
    );
    env.clock.advance(60);
    const { sessionId } = await env.identity.verification.start(account.id);
    await env.identity.verification.complete(account.id, sessionId);
    const unfreeze = async (secret: string) =>
      env.identity.emergency.unfreeze(
        (await env.identity.sessions.authenticate(tokens.accessToken))!,
        {
          verificationSessionId: sessionId,
          proof: { kind: 'password', password: secret },
        },
      );
    await expect(unfreeze('otra-cosa-12')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect((await env.identity.staff.account(account.id)).status).toBe('congelada');
    await unfreeze(password);
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    const step = await env.identity.access.verifyCode({
      challengeId,
      code: env.sender.lastCode(),
      device: DEVICE,
    });
    expect(step.status).toBe('second_factor_required');
  });
});
