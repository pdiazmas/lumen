import { ACCESS_TTL_SECONDS, REFRESH_RETRY_SECONDS } from '../sessions';
import { signUp } from '../testing';
import { freshIdentity } from './env';

const env = freshIdentity();

describe('sesiones (SEC-09, NUC-11, NUC-13)', () => {
  test('el token de acceso caduca a los 15 minutos', async () => {
    const { tokens } = await signUp(env);
    env.clock.advance(ACCESS_TTL_SECONDS + 1);
    expect(await env.identity.sessions.authenticate(tokens.accessToken)).toBeNull();
  });

  test('el refresco rota los tokens', async () => {
    const { tokens } = await signUp(env);
    const next = await env.identity.sessions.refresh(tokens.refreshToken);
    expect(next.refreshToken).not.toBe(tokens.refreshToken);
    expect(await env.identity.sessions.authenticate(next.accessToken)).not.toBeNull();
  });

  test('reutilizar un refresco ya usado revoca la sesión entera', async () => {
    const { tokens } = await signUp(env);
    const next = await env.identity.sessions.refresh(tokens.refreshToken);
    env.clock.advance(1);
    await env.identity.sessions.authenticate(next.accessToken);
    env.clock.advance(REFRESH_RETRY_SECONDS);
    await expect(env.identity.sessions.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(await env.identity.sessions.authenticate(next.accessToken)).toBeNull();
    await expect(env.identity.sessions.refresh(next.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  test.each([
    ['enseguida', 0],
    // Nadie ha usado lo entregado: la respuesta no llegó, por mucho que se tarde (D-224).
    ['horas después', 5 * 3600],
  ])(
    'repetir %s un refresco cuya respuesta se perdió da tokens nuevos y anula los primeros (ROB-20)',
    async (_when, wait) => {
      const { tokens } = await signUp(env);
      const lost = await env.identity.sessions.refresh(tokens.refreshToken);
      env.clock.advance(wait);
      const again = await env.identity.sessions.refresh(tokens.refreshToken);
      expect(await env.identity.sessions.authenticate(lost.accessToken)).toBeNull();
      expect(await env.identity.sessions.authenticate(again.accessToken)).not.toBeNull();
      // Solo queda una cadena viva: usar la anulada, aunque sea enseguida, cuenta como robo (ROB-20b).
      await expect(env.identity.sessions.refresh(lost.refreshToken)).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
      });
      expect(await env.identity.sessions.authenticate(again.accessToken)).toBeNull();
    },
  );

  test('perder dos respuestas seguidas no es un robo si nadie ha usado lo entregado (SEC-10)', async () => {
    const { tokens } = await signUp(env);
    await env.identity.sessions.refresh(tokens.refreshToken);
    env.clock.advance(3600);
    await env.identity.sessions.refresh(tokens.refreshToken);
    env.clock.advance(3600);
    const third = await env.identity.sessions.refresh(tokens.refreshToken);
    expect(await env.identity.sessions.authenticate(third.accessToken)).not.toBeNull();
  });

  test('repetir un refresco robado cierra la sesión aunque el acceso usado ya se haya borrado (SEC-10)', async () => {
    const { tokens } = await signUp(env);
    const next = await env.identity.sessions.refresh(tokens.refreshToken);
    env.clock.advance(60);
    await env.identity.sessions.authenticate(next.accessToken);
    env.clock.advance(2 * 24 * 3600);
    await env.identity.retention.purgeExpired();
    await expect(env.identity.sessions.refresh(tokens.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    await expect(env.identity.sessions.refresh(next.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  test('dos refrescos a la vez con el mismo token: solo vale lo que recibe el último (SEC-10)', async () => {
    const { tokens } = await signUp(env);
    const results = await Promise.all([
      env.identity.sessions.refresh(tokens.refreshToken),
      env.identity.sessions.refresh(tokens.refreshToken),
    ]);
    const alive = await Promise.all(
      results.map((r) => env.identity.sessions.authenticate(r.accessToken)),
    );
    expect(alive.filter(Boolean)).toHaveLength(1);
  });

  test('lista los dispositivos y cierra otro', async () => {
    const phone = await signUp(env);
    await signUp(env, { name: 'MacBook Air', platform: 'desktop' });
    const principal = (await env.identity.sessions.authenticate(phone.tokens.accessToken))!;
    const list = await env.identity.sessions.list(principal);
    expect(list.map((s) => [s.deviceName, s.current])).toEqual([
      ['iPhone de Marta', true],
      ['MacBook Air', false],
    ]);
    await env.identity.sessions.close(principal, list[1]!.id);
    expect(await env.identity.sessions.list(principal)).toHaveLength(1);
  });

  test('cerrar todas las demás deja solo la actual', async () => {
    const phone = await signUp(env);
    const mac = await signUp(env, { name: 'MacBook Air', platform: 'desktop' });
    const principal = (await env.identity.sessions.authenticate(phone.tokens.accessToken))!;
    await env.identity.sessions.closeOthers(principal);
    expect(await env.identity.sessions.authenticate(mac.tokens.accessToken)).toBeNull();
    expect(await env.identity.sessions.authenticate(phone.tokens.accessToken)).not.toBeNull();
  });

  test('no se puede cerrar la sesión de otra cuenta', async () => {
    const mine = await signUp(env);
    const principal = (await env.identity.sessions.authenticate(mine.tokens.accessToken))!;
    await expect(
      env.identity.sessions.close(
        { ...principal, accountId: '01900000-0000-7000-8000-000000000000' },
        principal.sessionId,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('avisos de seguridad para el centro (TRV-04)', () => {
  test('avisa de las sesiones nuevas en otros aparatos, no de la que se está usando', async () => {
    const phone = await signUp(env);
    env.clock.advance(60);
    const laptop = await signUp(env, { name: 'MacBook Air', platform: 'desktop' });
    const principal = (await env.identity.sessions.authenticate(phone.tokens.accessToken))!;
    const notices = await env.identity.center.notices!(principal);
    // Quien acaba de entrar no recibe como nuevas las sesiones que ya estaban abiertas.
    const newest = (await env.identity.sessions.authenticate(laptop.tokens.accessToken))!;
    expect(await env.identity.center.notices!(newest)).toEqual([]);
    expect(notices.map((n) => [n.kind, n.detail])).toEqual([['seguridad.session', 'MacBook Air']]);
    await env.identity.sessions.closeOthers(principal);
    // Ya cerrada sigue avisando: quien entra en una cuenta ajena y sale no borra su rastro.
    expect(await env.identity.center.notices!(principal)).toMatchObject([
      { kind: 'seguridad.session', ref: null },
    ]);
  });

  test('cambiar cómo se entra se avisa a los contactos de la cuenta', async () => {
    const { tokens } = await signUp(env);
    const { accountId } = (await env.identity.sessions.authenticate(tokens.accessToken))!;
    const told = () =>
      env.sender.sent.filter(({ template }) => template === 'access_changed').length;
    const before = told();
    await env.identity.secondFactor.enable(accountId, { password: 'correcta caballo pila' });
    expect(told()).toBe(before + 1);
    await env.identity.secondFactor.disable(accountId);
    expect(told()).toBe(before + 2);
  });

  test('recuerda cuándo se vio el centro sin tocar las preferencias', async () => {
    const { tokens } = await signUp(env);
    const { accountId } = (await env.identity.sessions.authenticate(tokens.accessToken))!;
    expect(await env.identity.notificationPrefs.seenAt(accountId)).toBeNull();
    const at = new Date('2026-12-21T10:00:00Z');
    await env.identity.notificationPrefs.markSeen(accountId, at);
    expect(await env.identity.notificationPrefs.seenAt(accountId)).toEqual(at);
    expect((await env.identity.notificationPrefs.get(accountId)).topics.social).toBe(true);
  });
});
