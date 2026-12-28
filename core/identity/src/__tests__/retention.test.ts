import { sessionTokens, sessions } from '../schema';
import { setupIdentity, signUp } from '../testing';

describe('plazos de conservación (SEC-32)', () => {
  test('un refresco usado se guarda siete días: hasta entonces, repetirlo cierra la sesión (GRA-04)', async () => {
    const env = await setupIdentity();
    const { tokens } = await signUp(env);
    const day = 24 * 3600;
    const next = await env.identity.sessions.refresh(tokens.refreshToken);
    env.clock.advance(6 * day);
    await env.identity.retention.purgeExpired();
    expect(await env.identity.ctx.db.select().from(sessionTokens)).toHaveLength(2);
    env.clock.advance(2 * day);
    await env.identity.retention.purgeExpired();
    expect(await env.identity.ctx.db.select().from(sessionTokens)).toHaveLength(1);
    await expect(env.identity.sessions.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    // Pasado el plazo solo se rechaza: la sesión buena sigue.
    await env.identity.sessions.refresh(next.refreshToken);
    await env.close();
  });

  test('borra tokens caducados y sesiones cerradas hace más de 90 días, y nada vigente', async () => {
    const env = await setupIdentity();
    const kept = await signUp(env);
    const closed = await signUp(env, { name: 'Tablet', platform: 'android' });
    const principal = (await env.identity.sessions.authenticate(kept.tokens.accessToken))!;
    const other = (await env.identity.sessions.authenticate(closed.tokens.accessToken))!;
    await env.identity.sessions.close({ ...other, accountId: other.accountId }, other.sessionId);

    env.clock.advance(91 * 24 * 3600);
    const fresh = await env.identity.sessions.refresh(kept.tokens.refreshToken).catch(() => null);
    expect(fresh).toBeNull(); // el refresco de 30 días ya caducó
    await env.identity.retention.purgeExpired();

    // La que quedó abierta sin poder renovarse sigue en el historial, pero cerrada (EST-67).
    const leftSessions = await env.identity.ctx.db.select().from(sessions);
    expect(leftSessions.map((s) => s.id)).toEqual([principal.sessionId]);
    expect(leftSessions[0]!.revokedAt).not.toBeNull();
    expect(await env.identity.sessions.openIds(principal.accountId)).toEqual([]);
    expect(await env.identity.ctx.db.select().from(sessionTokens)).toEqual([]);
    await env.close();
  });
});
