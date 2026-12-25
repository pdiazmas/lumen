import { RECOVERY_WAIT_SECONDS } from '@lumen/contracts';
import { describeAccount } from '../accounts';
import { FREE_FAILURES, WARN_AGAIN_EVERY } from '../second-factor';
import { DEVICE, signUp } from '../testing';
import { RENAMES_MAX } from '../usernames';
import { awaitingPassword, freshIdentity, sessionOf } from './env';

const env = freshIdentity();
const PASSWORD = 'castillo-gardeny-1';
const HOUR = 3600;

async function owner() {
  const { account, tokens } = await signUp(env);
  await env.identity.usernames.set(account.id, { username: 'martasoler', displayName: 'Marta' });
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  return { id: account.id, tokens };
}
const alive = async (token: string) => !!(await env.identity.sessions.authenticate(token));
async function readyRecovery() {
  const { recoveryId } = await env.identity.recovery.start('martasoler');
  await env.identity.recovery.verify(recoveryId);
  env.clock.advance(RECOVERY_WAIT_SECONDS);
  return recoveryId;
}

describe('adivinar la contraseña de dos pasos', () => {
  /** Quien lee los códigos: abre un paso intermedio nuevo en cada intento. */
  async function guess(password: string) {
    return env.identity.access.completeSecondFactor(await awaitingPassword(env), password);
  }

  test('los fallos se cuentan por cuenta, cada vez hay que esperar más y se avisa una vez', async () => {
    const { id } = await owner();
    await env.identity.secondFactor.enable(id, { password: PASSWORD });
    for (let i = 0; i < FREE_FAILURES; i++) {
      await expect(guess('otra-clave-mala-1')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
      env.clock.advance(30);
    }
    await expect(guess(PASSWORD)).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfter: 30 });
    env.clock.advance(30);
    await expect(guess('otra-clave-mala-1')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(guess(PASSWORD)).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfter: 120 });
    expect(env.sender.sent.filter((m) => m.template === 'password_guessing')).toHaveLength(1);
    env.clock.advance(120);
    await expect(guess(PASSWORD)).resolves.toMatchObject({ status: 'authenticated' });
    // Al acertar se empieza de cero.
    await expect(guess('otra-clave-mala-1')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(guess(PASSWORD)).resolves.toMatchObject({ status: 'authenticated' });
  });

  test('la espera no pasa de un cuarto de hora y, si siguen, se vuelve a avisar', async () => {
    const { id } = await owner();
    await env.identity.secondFactor.enable(id, { password: PASSWORD });
    const { secondFactor } = env.identity;
    for (let i = 0; i < FREE_FAILURES + WARN_AGAIN_EVERY; i++) {
      await expect(secondFactor.check(id, 'otra-clave-mala-1')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
      env.clock.advance(HOUR / 4);
    }
    expect(env.sender.sent.filter((m) => m.template === 'password_guessing')).toHaveLength(2);
    await expect(secondFactor.check(id, PASSWORD)).resolves.toBeUndefined();
  });
});

test('reactivar echa a quien entró mientras estaba congelada, y el selfie no verifica a nadie', async () => {
  const { account, tokens } = await signUp(env);
  await env.identity.secondFactor.enable(account.id, { password: PASSWORD });
  const me = (await env.identity.sessions.authenticate(tokens.accessToken))!;
  await env.identity.emergency.freeze(me);
  const thief = await env.identity.sessions.open(account.id, DEVICE);
  env.clock.advance(1);
  const { sessionId } = await env.identity.verification.start(account.id);
  await env.identity.verification.complete(account.id, sessionId);
  await env.identity.emergency.unfreeze(me, {
    verificationSessionId: sessionId,
    proof: { kind: 'password', password: PASSWORD },
  });
  expect(await alive(tokens.accessToken)).toBe(true);
  expect(await alive(thief.accessToken)).toBe(false);
  expect((await env.identity.staff.account(account.id)).verification).not.toBe('approved');
});

describe('recuperar la cuenta', () => {
  test('cerrada por moderación, termina con una sesión limitada', async () => {
    const { id } = await owner();
    const recoveryId = await readyRecovery();
    await env.identity.staff.close(id);
    const result = await env.identity.recovery.finish(recoveryId, DEVICE);
    if (result.status !== 'authenticated') throw new Error();
    expect(await env.identity.sessions.authenticate(result.tokens.accessToken)).toMatchObject({
      closed: true,
    });
  });

  test('una sesión ya cerrada no deja puesta una contraseña', async () => {
    const { id, tokens } = await owner();
    const thief = (await env.identity.sessions.authenticate(tokens.accessToken))!;
    await env.identity.recovery.finish(await readyRecovery(), DEVICE);
    await expect(
      env.identity.secondFactor.enable(id, { password: PASSWORD }, thief.sessionId),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await env.identity.secondFactor.isEnabled(id)).toBe(false);
  });

  test('una entrada cuya prueba deja de valer no abre sesión', async () => {
    const { id } = await owner();
    await expect(env.identity.sessions.open(id, DEVICE, async () => false)).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });
  });

  test('cancelar cuando ya ha terminado lo dice', async () => {
    const { id } = await owner();
    await env.identity.recovery.finish(await readyRecovery(), DEVICE);
    await expect(env.identity.recovery.cancel(await sessionOf(env, id))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});

test('el @usuario cambia pocas veces al mes', async () => {
  const { id } = await owner();
  const rename = (username: string) =>
    env.identity.usernames.set(id, { username, displayName: 'Marta' });
  for (let i = 0; i < RENAMES_MAX; i++) await rename(`marta_nueva${i}`);
  await expect(rename('marta_otra')).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  env.clock.advance(31 * 24 * HOUR);
  await expect(rename('marta_otra')).resolves.toBeUndefined();
});

test('alternar dos nombres también gasta los cambios, y recuperar la cuenta los devuelve', async () => {
  const { id } = await owner();
  const rename = (username: string) =>
    env.identity.usernames.set(id, { username, displayName: 'Marta' });
  for (let i = 0; i < RENAMES_MAX; i++) await rename(i % 2 ? 'marta_a' : 'marta_b');
  await expect(rename('marta_a')).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  const recovery = await env.identity.recovery.start('marta_b');
  await env.identity.recovery.verify(recovery.recoveryId);
  env.clock.advance(24 * HOUR);
  await env.identity.recovery.finish(recovery.recoveryId, DEVICE);
  await expect(rename('marta_a')).resolves.toBeUndefined();
});

test('los fallos de otra persona al entrar no impiden a la dueña reactivar su cuenta', async () => {
  const { account, tokens } = await signUp(env);
  const { secondFactor, emergency, verification, sessions } = env.identity;
  await secondFactor.enable(account.id, { password: PASSWORD });
  const me = (await sessions.authenticate(tokens.accessToken))!;
  await emergency.freeze(me);
  for (let i = 0; i < FREE_FAILURES; i++)
    await secondFactor.check(account.id, 'otra-clave-mala-1').catch(() => undefined);
  await expect(secondFactor.check(account.id, PASSWORD)).rejects.toMatchObject({
    code: 'RATE_LIMITED',
  });
  env.clock.advance(1);
  env.verifier.outcome = 'needs_review';
  const left = await verification.start(account.id);
  await verification.complete(account.id, left.sessionId);
  env.verifier.outcome = 'approved';
  const { sessionId } = await verification.start(account.id);
  await verification.complete(account.id, sessionId);
  await emergency.unfreeze(me, {
    verificationSessionId: sessionId,
    proof: { kind: 'password', password: PASSWORD },
  });
  // El selfie que se quedó esperando ya no lo mira nadie ni se confunde con su verificación.
  await expect(verification.complete(account.id, left.sessionId)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});

test('soporte deja repetir la verificación a quien se marcó como menor por error', async () => {
  const { account } = await signUp(env);
  const { staff, verification } = env.identity;
  await expect(staff.clearUnderage(account.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  env.verifier.outcome = 'underage';
  const wrong = await verification.start(account.id);
  await verification.complete(account.id, wrong.sessionId);
  await expect(verification.start(account.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await staff.clearUnderage(account.id);
  expect(env.sender.sent.at(-1)).toMatchObject({ template: 'verification_again' });
  env.verifier.outcome = 'approved';
  const again = await verification.start(account.id);
  await verification.complete(account.id, again.sessionId);
  expect((await staff.account(account.id)).verification).toBe('approved');
});

test('lo que pidió una sesión que se cierra mientras espera ya no se hace (APA8-08)', async () => {
  const { id, tokens } = await owner();
  const { sessions, secondFactor, usernames, emergency, passkeys } = env.identity;
  await secondFactor.enable(id, { password: PASSWORD });
  const thief = (await sessions.authenticate(tokens.accessToken))!;
  await sessions.closeAll(id);
  const late = [
    secondFactor.disable(id, thief.sessionId),
    usernames.set(id, { username: 'del.ladron' }, thief.sessionId),
    passkeys.remove(id, 'cualquiera', thief.sessionId),
    emergency.freeze(thief),
  ];
  for (const step of await Promise.allSettled(late))
    expect(step).toMatchObject({ status: 'rejected', reason: { code: 'UNAUTHENTICATED' } });
  expect(await secondFactor.isEnabled(id)).toBe(true);
  expect(await env.identity.staff.account(id)).toMatchObject({ username: 'martasoler' });
});

test('cambiar solo el @usuario no toca el nombre visible (APA8-01)', async () => {
  const { id } = await owner();
  await env.identity.usernames.setDisplayName(id, 'Marta Nueva');
  await env.identity.usernames.set(id, { username: 'marta.nueva' });
  expect(await describeAccount(env.identity.ctx, id)).toMatchObject({
    username: 'marta.nueva',
    displayName: 'Marta Nueva',
  });
});
