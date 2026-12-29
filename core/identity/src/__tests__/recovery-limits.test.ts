import { RECOVERY_WAIT_SECONDS } from '@lumen/contracts';
import { RECOVERY_RETRY_SECONDS } from '../recovery';
import { DEVICE, signUp } from '../testing';
import { freshIdentity, sessionOf } from './env';

const env = freshIdentity();

async function verified(username: string, phone: string) {
  const session = await signUp(env, DEVICE, phone);
  const { id } = session.account;
  await env.identity.usernames.set(id, { username, displayName: username });
  const { sessionId } = await env.identity.verification.start(id);
  await env.identity.verification.complete(id, sessionId);
  return session;
}
const forbidden = { code: 'FORBIDDEN' };

describe('recuperación de la cuenta: casos que no deben entrar (NUC-14)', () => {
  test('con la verificación simulada en internet, nadie entra: ni empezando ni con una ya lista', async () => {
    await verified('martasoler', '+34600000001');
    const { recovery, ctx } = env.identity;
    const { recoveryId } = await recovery.start('martasoler');
    await recovery.verify(recoveryId);
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    ctx.recoveryOpen = false;
    const closed = { code: 'RECOVERY_CLOSED' };
    await expect(recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject(closed);
    await expect(recovery.verify(recoveryId)).rejects.toMatchObject(closed);
    expect((await recovery.status(recoveryId)).status).toBe('rejected');
    // La misma respuesta exista o no la cuenta.
    for (const username of ['martasoler', 'nadie'])
      await expect(recovery.start(username)).rejects.toMatchObject(closed);
  });

  test('la espera es de 24 horas: un segundo antes todavía no', async () => {
    expect(RECOVERY_WAIT_SECONDS).toBe(24 * 3600);
    await verified('martasoler', '+34600000001');
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    await env.identity.recovery.verify(recoveryId);
    env.clock.advance(RECOVERY_WAIT_SECONDS - 1);
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('waiting');
    await expect(env.identity.recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject(forbidden);
    env.clock.advance(1);
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('ready');
  });

  test('terminada una vez, se puede repetir si se perdió la respuesta, pero solo cinco minutos', async () => {
    await verified('martasoler', '+34600000001');
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    await env.identity.recovery.verify(recoveryId);
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    await env.identity.recovery.finish(recoveryId, DEVICE);
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('completed');
    expect(RECOVERY_RETRY_SECONDS).toBe(300);
    env.clock.advance(RECOVERY_RETRY_SECONDS - 1);
    await env.identity.recovery.finish(recoveryId, DEVICE);
    env.clock.advance(1);
    await expect(env.identity.recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject(forbidden);
  });

  test.each(['rejected', 'underage'] as const)(
    'con el resultado «%s» no empieza la espera ni se avisa a nadie',
    async (outcome) => {
      await verified('martasoler', '+34600000001');
      const { recoveryId } = await env.identity.recovery.start('martasoler');
      const sent = env.sender.sent.length;
      env.verifier.outcome = outcome;
      expect(await env.identity.recovery.verify(recoveryId)).toEqual({
        status: 'rejected',
        readyAt: null,
      });
      expect(env.sender.sent).toHaveLength(sent);
      env.clock.advance(RECOVERY_WAIT_SECONDS);
      await expect(env.identity.recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject(
        forbidden,
      );
    },
  );

  test('volver a comprobar no reinicia la espera ni repite el aviso', async () => {
    await verified('martasoler', '+34600000001');
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    const first = await env.identity.recovery.verify(recoveryId);
    const sent = env.sender.sent.length;
    env.clock.advance(3600);
    expect(await env.identity.recovery.verify(recoveryId)).toEqual(first);
    expect(env.sender.sent).toHaveLength(sent);
  });

  test('una cuenta sin verificar no se puede recuperar aunque el selfie sea bueno', async () => {
    const { account } = await signUp(env);
    await env.identity.usernames.set(account.id, { username: 'marta', displayName: 'Marta' });
    const { recoveryId } = await env.identity.recovery.start('marta');
    expect((await env.identity.recovery.verify(recoveryId)).status).toBe('rejected');
    expect(await env.identity.recovery.pending(account.id)).toEqual({
      pending: false,
      readyAt: null,
      canCancel: true,
    });
  });

  test('cancelar es de cada cuenta y vale también sin haber pasado el selfie', async () => {
    const marta = await verified('martasoler', '+34600000001');
    const adrian = await verified('adrianr', '+34600000002');
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    await env.identity.recovery.verify(recoveryId);
    const unchecked = await env.identity.recovery.start('martasoler');
    await expect(
      env.identity.recovery.cancel(await sessionOf(env, adrian.account.id)),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('waiting');
    expect((await env.identity.recovery.pending(adrian.account.id)).pending).toBe(false);
    await env.identity.recovery.cancel(await sessionOf(env, marta.account.id));
    expect((await env.identity.recovery.verify(unchecked.recoveryId)).status).toBe('cancelled');
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    await expect(env.identity.recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject(forbidden);
  });
});
