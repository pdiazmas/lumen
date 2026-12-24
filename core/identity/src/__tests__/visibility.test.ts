import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import { DEVICE, setupIdentity, signUp } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

let phone = 0;
async function person(username: string, displayName = username) {
  const session = await signUp(env, DEVICE, `+3460001${String(++phone).padStart(4, '0')}`);
  await env.identity.usernames.set(session.account.id, { username, displayName });
  return { ...session, id: session.account.id };
}
const found = async (viewer: string, query: string) =>
  (await env.identity.directory.search(viewer, query)).map((p) => p.username);

describe('quién sale en el directorio (NUC-02, NUC-19, TRV-22)', () => {
  test('el bloqueo esconde en los dos sentidos: ni quien bloquea ni quien es bloqueado', async () => {
    const marta = await person('marta');
    const adrian = await person('adrian');
    await env.identity.blocks.block(marta.id, adrian.id);
    expect(await found(marta.id, 'adrian')).toEqual([]);
    expect(await found(adrian.id, 'marta')).toEqual([]);
    await env.identity.blocks.unblock(marta.id, adrian.id);
    expect(await found(adrian.id, 'marta')).toEqual(['marta']);
  });

  test('una cuenta restringida o cerrada no sale en ninguna búsqueda; al levantarlo, vuelve', async () => {
    const marta = await person('marta');
    const adrian = await person('adrian');
    const { directory, staff } = env.identity;
    for (const measure of ['restrict', 'close'] as const) {
      await staff[measure](adrian.id);
      expect(await found(marta.id, 'adrian')).toEqual([]);
      expect(await directory.byUsername('adrian')).toBeNull();
      expect(await directory.isActive(adrian.id)).toBe(false);
      await expect(directory.profile(adrian.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    await staff.reinstate(adrian.id);
    expect(await found(marta.id, 'adrian')).toEqual(['adrian']);
  });

  test('% y _ se buscan tal cual y se devuelven como mucho veinte', async () => {
    const marta = await person('marta');
    await person('ana_ruiz', 'Ana 100%');
    await person('anaxruiz', 'Ana cien');
    expect(await found(marta.id, 'ana_')).toEqual(['ana_ruiz']);
    expect(await found(marta.id, '%')).toEqual(['ana_ruiz']);
    for (let i = 0; i < 21; i++) await person(`vecina${String(i).padStart(2, '0')}`);
    expect(await found(marta.id, 'vecina')).toHaveLength(20);
  });
});

describe('nombres que no se pueden elegir (SEG-41)', () => {
  test.each(['lumen', 'lumen_ayuda', 'equipolumen', 'soporte', 'admin'])(
    '«%s» no está libre ni se puede guardar',
    async (username) => {
      const { account } = await signUp(env);
      expect(await env.identity.usernames.isAvailable(username)).toBe(false);
      await expect(
        env.identity.usernames.set(account.id, { username, displayName: 'Marta' }),
      ).rejects.toMatchObject({ code: 'USERNAME_TAKEN' });
    },
  );

  test('el nombre visible reservado se rechaza también al darse de alta, y no guarda nada', async () => {
    const { account } = await signUp(env);
    await expect(
      env.identity.usernames.set(account.id, { username: 'marta', displayName: 'Soporte LUMEN' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await env.identity.usernames.isAvailable('marta')).toBe(true);
  });

  test('ni se cuela después, al editar el perfil', async () => {
    const { id } = await person('marta', 'Marta Soler');
    await expect(env.identity.usernames.setDisplayName(id, 'Soporte LUMEN')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect((await env.identity.directory.profile(id)).displayName).toBe('Marta Soler');
  });
});

describe('avisos y ajustes: cada cuenta los suyos (NUC-09, NUC-16, TRV-04)', () => {
  test('los modos, las preferencias y el historial de una cuenta no cambian los de otra', async () => {
    const marta = await person('marta');
    const adrian = await person('adrian');
    const { modes, consents, notificationPrefs } = env.identity;
    const before = await modes.list(adrian.id);
    await modes.update(marta.id, 'dating', { enabled: true });
    await notificationPrefs.set(marta.id, { ...NOTIFICATION_DEFAULTS, quietHours: true });
    await consents.decide(marta.id, {
      decisions: [{ purpose: 'cross_contacts_dating', granted: true }],
    });
    expect(await modes.list(adrian.id)).toEqual(before);
    expect(await notificationPrefs.get(adrian.id)).toEqual(NOTIFICATION_DEFAULTS);
    expect((await consents.history(adrian.id)).map((c) => c.purpose)).toEqual(['terms']);
  });

  test('ver el centro de avisos no pisa las preferencias elegidas, ni al revés', async () => {
    const { id } = await person('marta');
    const { notificationPrefs } = env.identity;
    const chosen = { ...NOTIFICATION_DEFAULTS, quietHours: !NOTIFICATION_DEFAULTS.quietHours };
    await notificationPrefs.set(id, chosen);
    const seen = env.clock.now();
    await notificationPrefs.markSeen(id, seen);
    expect(await notificationPrefs.get(id)).toEqual(chosen);
    await notificationPrefs.set(id, NOTIFICATION_DEFAULTS);
    expect(await notificationPrefs.seenAt(id)).toEqual(seen);
  });

  test('el aviso de sesión nueva es de la propia cuenta y dura 30 días', async () => {
    const marta = await person('marta');
    await person('adrian');
    const me = (await env.identity.sessions.authenticate(marta.tokens.accessToken))!;
    const notices = () => env.identity.center.notices!(me);
    expect(await notices()).toEqual([]);
    env.clock.advance(1);
    const { challengeId } = await env.identity.otp.start({
      contact: { channel: 'phone', destination: `+3460001${String(phone - 1).padStart(4, '0')}` },
    });
    await env.identity.access.verifyCode({
      challengeId,
      code: env.sender.lastCode(),
      device: { name: 'iPad', platform: 'ios' },
    });
    expect(await notices()).toEqual([expect.objectContaining({ detail: 'iPad' })]);
    env.clock.advance(30 * 24 * 3600);
    expect(await notices()).toEqual([]);
  });

  test('una revisión aprobada a mano cuenta como mayor de edad para reactivar (NUC-25)', async () => {
    const { id, tokens } = await person('marta');
    const password = 'castillo-gardeny-1';
    await env.identity.secondFactor.enable(id, { password });
    await env.identity.emergency.freeze(
      (await env.identity.sessions.authenticate(tokens.accessToken))!,
    );
    env.clock.advance(60);
    env.verifier.outcome = 'needs_review';
    const { sessionId } = await env.identity.verification.start(id);
    await env.identity.verification.complete(id, sessionId);
    const unfreeze = () =>
      env.identity.emergency.unfreeze(id, {
        verificationSessionId: sessionId,
        proof: { kind: 'password', password },
      });
    await expect(unfreeze()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await env.identity.staff.decideKyc(sessionId, { outcome: 'aprobar' });
    await unfreeze();
    expect((await env.identity.staff.account(id)).status).toBe('activa');
  });
});
