import { RECOVERY_WAIT_SECONDS, type Destination } from '@lumen/contracts';
import { UNFREEZE_ATTEMPTS } from '../emergency';
import { REVIEWS_PER_ACCOUNT } from '../recovery';
import { DEVICE, PHONE, signUp } from '../testing';
import { freshIdentity, sessionOf } from './env';

const env = freshIdentity();
const DAY = 24 * 3600;
const THIEF_PHONE = { channel: 'phone', destination: '+34600000099' } as const;
const THIEF_EMAIL = { channel: 'email', destination: 'ladron@example.com' } as const;
const PASSWORD = 'Una-clave-larga-12';

async function victim() {
  const session = await signUp(env);
  const { id } = session.account;
  await env.identity.usernames.set(id, { username: 'martasoler', displayName: 'Marta' });
  const { sessionId } = await env.identity.verification.start(id);
  await env.identity.verification.complete(id, sessionId);
  // Ya no es una cuenta recién hecha.
  env.clock.advance(90 * DAY);
  return id;
}
async function addContact(accountId: string, contact: Destination) {
  const { challengeId } = await env.identity.contacts.start(contact);
  await env.identity.contacts.verify(
    await sessionOf(env, accountId),
    challengeId,
    env.sender.lastCode(),
  );
}
async function approvedRecovery() {
  const { recoveryId } = await env.identity.recovery.start('martasoler');
  await env.identity.recovery.verify(recoveryId);
  return recoveryId;
}
async function enter(contact: Destination) {
  const { challengeId } = await env.identity.otp.start({ contact });
  return env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device: DEVICE,
  });
}
const told = (template: string) =>
  env.sender.sent.filter((m) => m.template === template).map((m) => m.address);

describe('un ladrón dentro de la cuenta (NUC-14)', () => {
  test('recuperarla deshace los contactos que puso y devuelve el que quitó', async () => {
    const id = await victim();
    await addContact(id, THIEF_PHONE);
    await addContact(id, THIEF_EMAIL);
    const recoveryId = await approvedRecovery();
    expect(told('recovery_started').sort()).toEqual(
      [PHONE, THIEF_PHONE, THIEF_EMAIL].map((c) => c.destination).sort(),
    );
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    await env.identity.recovery.finish(recoveryId, DEVICE);
    expect(await env.identity.contacts.list(id)).toEqual([PHONE]);
    await expect(enter(THIEF_PHONE)).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    expect(await enter(PHONE)).toMatchObject({ account: { id } });
  });

  test('con el contacto recién cambiado no se cancela la recuperación desde una sesión', async () => {
    const id = await victim();
    await approvedRecovery();
    expect(await env.identity.recovery.pending(id)).toMatchObject({ canCancel: true });
    await addContact(id, THIEF_PHONE);
    expect(await env.identity.recovery.pending(id)).toMatchObject({
      pending: true,
      canCancel: false,
    });
    const me = await sessionOf(env, id);
    await expect(env.identity.recovery.cancel(me)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // Ni esperando a que el cambio cumpla un mes: se cuenta desde que se pidió.
    env.clock.advance(6 * DAY);
    await expect(env.identity.recovery.cancel(me)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('un cambio de hace más de un mes se queda, y ya no impide cancelar', async () => {
    const id = await victim();
    await addContact(id, THIEF_PHONE);
    env.clock.advance(31 * DAY);
    const recoveryId = await approvedRecovery();
    expect(await env.identity.recovery.pending(id)).toMatchObject({ canCancel: true });
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    await env.identity.recovery.finish(recoveryId, DEVICE);
    expect(await env.identity.contacts.list(id)).toEqual([THIEF_PHONE]);
  });

  test('si el contacto de antes ya es de otra cuenta, sale igual el del ladrón y se pide uno nuevo', async () => {
    const id = await victim();
    await addContact(id, THIEF_PHONE);
    await signUp(env, DEVICE, PHONE.destination);
    const recoveryId = await approvedRecovery();
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    await env.identity.recovery.finish(recoveryId, DEVICE);
    expect(await env.identity.contacts.list(id)).toEqual([]);
    expect(told('contact_removed')).toEqual([PHONE.destination, THIEF_PHONE.destination]);
    // Sin contactos no hay código que pedir: la sesión recuperada puede poner uno.
    const me = await sessionOf(env, id);
    env.clock.advance(DAY);
    await env.identity.confirmation.assertRecent(me);
    await addContact(id, THIEF_EMAIL);
    await expect(env.identity.confirmation.assertRecent(me)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });
  });

  test('con un contacto de antes, el dueño para una recuperación ajena con su código', async () => {
    const id = await victim();
    await addContact(id, THIEF_EMAIL);
    const recoveryId = await approvedRecovery();
    expect(await env.identity.recovery.pending(id)).toMatchObject({ canCancel: true });
    const me = await sessionOf(env, id);
    // Una sesión recién abierta no basta: se puede haber entrado con el contacto del ladrón.
    const { recovery, confirmation } = env.identity;
    await expect(recovery.cancel(me)).rejects.toMatchObject({ code: 'CONFIRMATION_REQUIRED' });
    const { challengeId } = await confirmation.start(me);
    await confirmation.confirm(me, challengeId, env.sender.lastCode());
    await recovery.cancel(me);
    expect((await recovery.status(recoveryId)).status).toBe('cancelled');
    await recovery.assertMayStop(await sessionOf(env, id));
  });

  test('soporte para la que el dueño no puede parar', async () => {
    const id = await victim();
    await addContact(id, THIEF_PHONE);
    const recoveryId = await approvedRecovery();
    await env.identity.staff.stopRecovery(id);
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('cancelled');
    expect(told('recovery_stopped')).toEqual([THIEF_PHONE.destination]);
    await expect(env.identity.staff.stopRecovery(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('el @usuario de antes sirve un mes para recuperar, y nadie más lo coge', async () => {
    const id = await victim();
    const { usernames, recovery } = env.identity;
    await usernames.set(id, { username: 'otro_nombre', displayName: 'Marta' });
    expect(told('username_changed')).toEqual([PHONE.destination]);
    const other = await signUp(env, DEVICE, THIEF_PHONE.destination);
    expect(await usernames.isAvailable('martasoler', other.account.id)).toBe(false);
    expect(await usernames.isAvailable('martasoler', id)).toBe(true);
    const { recoveryId } = await recovery.start('martasoler');
    expect((await recovery.verify(recoveryId)).status).toBe('waiting');
    env.clock.advance(31 * DAY);
    expect(await usernames.isAvailable('martasoler', other.account.id)).toBe(true);
  });

  test('un cambio de contacto a medias no entra después de recuperar', async () => {
    const id = await victim();
    const thief = await sessionOf(env, id);
    const { challengeId } = await env.identity.contacts.start(THIEF_EMAIL);
    const code = env.sender.lastCode();
    await env.identity.sessions.closeAll(id);
    await expect(env.identity.contacts.verify(thief, challengeId, code)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(await env.identity.contacts.list(id)).toEqual([PHONE]);
  });

  test('añadir un contacto avisa a los demás, y repetir el mismo no cambia nada', async () => {
    const id = await victim();
    await addContact(id, THIEF_EMAIL);
    expect(told('contact_added')).toEqual([PHONE.destination]);
    await addContact(id, THIEF_EMAIL);
    expect(told('contact_added')).toHaveLength(1);
    expect(told('contact_removed')).toEqual([]);
  });

  test('el código de confirmar va al contacto más antiguo', async () => {
    const id = await victim();
    env.clock.advance(1);
    await addContact(id, THIEF_EMAIL);
    const { account, tokens } = (await enter(PHONE)) as Awaited<ReturnType<typeof signUp>>;
    expect(account.id).toBe(id);
    const principal = (await env.identity.sessions.authenticate(tokens.accessToken))!;
    expect(await env.identity.confirmation.start(principal)).toMatchObject({ channel: 'phone' });
  });
});

describe('dos recuperaciones y repetir el final', () => {
  test('dos comprobadas a la vez: queda una en marcha', async () => {
    await victim();
    const started = await Promise.all([1, 2].map(() => env.identity.recovery.start('martasoler')));
    await Promise.all(started.map((r) => env.identity.recovery.verify(r.recoveryId)));
    const states = await Promise.all(
      started.map((r) => env.identity.recovery.status(r.recoveryId)),
    );
    expect(states.map((s) => s.status).sort()).toEqual(['cancelled', 'waiting']);
  });

  test('repetir el final sustituye la sesión que abrió, y no vale si el dueño la ha cerrado', async () => {
    const id = await victim();
    const recoveryId = await approvedRecovery();
    env.clock.advance(RECOVERY_WAIT_SECONDS);
    const { recovery, sessions } = env.identity;
    await Promise.all([1, 2, 3].map(() => recovery.finish(recoveryId, DEVICE)));
    expect(await sessions.openIds(id)).toHaveLength(1);
    await sessions.closeAll(id);
    await expect(recovery.finish(recoveryId, DEVICE)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('comprobación dudosa al recuperar', () => {
  async function doubtful() {
    await victim();
    env.verifier.outcome = 'needs_review';
    const { recoveryId, sessionId } = await env.identity.recovery.start('martasoler');
    expect(await env.identity.recovery.verify(recoveryId)).toEqual({
      status: 'waiting',
      readyAt: null,
    });
    expect(await env.identity.staff.kycQueue()).toMatchObject([{ sessionId, recovery: true }]);
    return { recoveryId, sessionId };
  }

  test('la aprueba el personal: empieza la espera y se avisa al dueño', async () => {
    const { recoveryId, sessionId } = await doubtful();
    env.verifier.outcome = 'approved';
    await env.identity.staff.decideKyc(sessionId, { outcome: 'aprobar' });
    expect(await env.identity.recovery.status(recoveryId)).toMatchObject({
      status: 'waiting',
      readyAt: expect.any(String),
    });
    expect(told('recovery_started')).toEqual([PHONE.destination]);
    expect(await env.identity.staff.kycQueue()).toEqual([]);
  });

  test('la rechaza el personal: se acaba, y la cuenta sigue verificada', async () => {
    const { recoveryId, sessionId } = await doubtful();
    await env.identity.staff.decideKyc(sessionId, { outcome: 'rechazar' });
    expect((await env.identity.recovery.status(recoveryId)).status).toBe('rejected');
    const id = (await env.identity.staff.idByUsername('martasoler'))!;
    expect((await env.identity.staff.account(id)).verification).toBe('approved');
  });
});

test('en la cola solo caben unas pocas comprobaciones dudosas de una cuenta', async () => {
  const id = await victim();
  env.verifier.outcome = 'needs_review';
  const states: string[] = [];
  for (let i = 0; i <= REVIEWS_PER_ACCOUNT; i++) {
    const { recoveryId } = await env.identity.recovery.start('martasoler');
    states.push((await env.identity.recovery.verify(recoveryId)).status);
  }
  expect(states).toEqual([...Array(REVIEWS_PER_ACCOUNT).fill('waiting'), 'rejected']);
  expect(await env.identity.staff.kycQueue()).toHaveLength(REVIEWS_PER_ACCOUNT);
  await env.identity.recovery.cancel(await sessionOf(env, id));
  expect(await env.identity.staff.verificationHistory(id)).not.toContainEqual(
    expect.objectContaining({ status: 'needs_review' }),
  );
});

test('cada selfie vale para cinco contraseñas falladas al reactivar', async () => {
  const id = await victim();
  await env.identity.secondFactor.enable(id, { password: PASSWORD });
  const { tokens } = await env.identity.access
    .signIn(id, DEVICE)
    .then((r) => r as never as Awaited<ReturnType<typeof signUp>>);
  await env.identity.emergency.freeze(
    (await env.identity.sessions.authenticate(tokens.accessToken))!,
  );
  env.clock.advance(1);
  const selfie = async () => {
    const { sessionId } = await env.identity.verification.start(id);
    await env.identity.verification.complete(id, sessionId);
    return sessionId;
  };
  const unfreeze = (verificationSessionId: string, password: string) =>
    env.identity.emergency.unfreeze(id, {
      verificationSessionId,
      proof: { kind: 'password', password },
    });
  const first = await selfie();
  for (let i = 0; i < UNFREEZE_ATTEMPTS; i++)
    await expect(unfreeze(first, 'otra-clave-mala-1')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  await expect(unfreeze(first, PASSWORD)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await unfreeze(await selfie(), PASSWORD);
});
