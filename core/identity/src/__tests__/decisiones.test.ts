import { CURRENT_TERMS_VERSION, plusChangeCents } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { acceptTerms, describeAccount } from '../accounts';
import { accounts, usedPerks } from '../schema';
import { DEVICE, signUp } from '../testing';
import { buy, freshIdentity, namedAccount } from './env';

const DAY = 86_400;
const PHONE = '+34600000101';
const env = freshIdentity();
const verify = async (id: string) => {
  const { sessionId } = await env.identity.verification.start(id);
  await env.identity.verification.complete(id, sessionId);
};

test('quien resulta ser menor queda limitado en el acto, y al corregirlo vuelve solo (NUC-06)', async () => {
  const id = await namedAccount(env, 'marta', PHONE);
  const { directory, staff } = env.identity;
  env.verifier.outcome = 'underage';
  await verify(id);
  expect(await directory.isActive(id)).toBe(false);
  expect(await directory.restrictedAmong([id])).toEqual(new Set([id]));
  expect(await staff.account(id)).toMatchObject({ status: 'restringida' });
  expect(await staff.search('', 'restringidos')).toHaveLength(1);
  // Una decisión sobre otro caso no le quita el límite.
  await staff.reinstate(id);
  expect(await directory.isActive(id)).toBe(false);
  await staff.clearUnderage(id);
  expect(await directory.isActive(id)).toBe(true);
});

test('cerrada por estafa, su dinero espera a soporte, y lo aprobado no se vuelve a retener', async () => {
  const id = await namedAccount(env, 'marta', PHONE);
  const { directory, staff } = env.identity;
  await staff.close(id, false);
  expect(await directory.closedAmong([id])).toEqual(new Set([id]));
  expect(await staff.fundsHeld(id)).toBe(false);
  await expect(staff.releaseFunds(id)).rejects.toMatchObject({ code: 'CONFLICT' });
  await staff.close(id, true);
  expect(await directory.fundsHeldAmong([id])).toEqual(new Set([id]));
  await staff.releaseFunds(id);
  await staff.close(id, true);
  expect(await staff.fundsHeld(id)).toBe(false);
  await staff.reinstate(id);
  await staff.close(id, true);
  expect(await staff.fundsHeld(id)).toBe(true);
});

describe('lo que se da una vez por persona (NUC-21, TRV-13)', () => {
  const again = async () => (await signUp(env, DEVICE, PHONE)).account.id;

  test('borrar la cuenta y volver no da otro mes gratis; pasado un año, sí', async () => {
    const first = await again();
    await env.identity.plus.subscribe(first, buy('plus'));
    await env.identity.privacy.deleteAccount(first);
    const second = await again();
    expect(await env.identity.plus.status(second)).toMatchObject({ trialAvailable: false });
    expect(await env.identity.plus.subscribe(second, buy('plus'))).toMatchObject({ trial: false });
    await env.identity.privacy.deleteAccount(second);
    env.clock.advance(365 * DAY - 1);
    await env.identity.retention.purgeExpired();
    expect(await env.identity.plus.status(await again())).toMatchObject({ trialAvailable: false });
    env.clock.advance(2);
    await env.identity.retention.purgeExpired();
    expect(await env.identity.ctx.db.select().from(usedPerks)).toEqual([]);
  });

  test('tampoco vuelve a valer una invitación, y quien no usó nada no deja huella', async () => {
    await namedAccount(env, 'jordi', '+34600000102');
    env.clock.advance(1);
    const first = await again();
    await env.identity.privacy.deleteAccount(first);
    expect(await env.identity.ctx.db.select().from(usedPerks)).toEqual([]);
    const second = await again();
    await env.identity.invitations.accept(second, 'jordi');
    await env.identity.privacy.deleteAccount(second);
    const third = await again();
    await expect(env.identity.invitations.accept(third, 'jordi')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(await env.identity.plus.status(third)).toMatchObject({ trialAvailable: true });
  });
});

test('subir de nivel cobra hoy la diferencia de lo que queda de periodo (NUC-21)', async () => {
  const { account } = await signUp(env);
  const { plus } = env.identity;
  const now = () => env.clock.now();
  const cents = async (tier: 'plus' | 'total') =>
    plusChangeCents(await plus.status(account.id), tier, now());
  expect(await cents('total')).toBe(0);
  await plus.subscribe(account.id, buy('plus'));
  expect(await cents('total')).toBe(0);
  env.clock.advance(45 * DAY);
  expect(await cents('total')).toBe(350);
  await plus.subscribe(account.id, buy('total'));
  expect(await cents('plus')).toBe(0);
  await plus.cancel(account.id);
  env.clock.advance(40 * DAY);
  expect(await cents('plus')).toBe(799);
});

test('una contraseña muy usada no vale; una frase sin números, sí (NUC-04)', async () => {
  const { account } = await signUp(env);
  const enable = (password: string) => env.identity.secondFactor.enable(account.id, { password });
  for (const password of ['Qwerty123456', '123412341234', 'lumenlumenlumen'])
    await expect(enable(password)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  await enable('el castillo de gardeny');
  expect(await env.identity.secondFactor.isEnabled(account.id)).toBe(true);
});

test('con un cambio importante de los Términos hay que aceptarlos, y queda en el historial (NUC-23)', async () => {
  const { account } = await signUp(env);
  expect(account).not.toHaveProperty('termsPending');
  const { ctx } = env.identity;
  await ctx.db.update(accounts).set({ termsVersion: '2026-01' }).where(eq(accounts.id, account.id));
  expect(await describeAccount(ctx, account.id)).toMatchObject({ termsPending: true });
  await expect(acceptTerms(ctx, account.id, '2026-01')).rejects.toMatchObject({
    code: 'APP_OUTDATED',
  });
  await acceptTerms(ctx, account.id, CURRENT_TERMS_VERSION);
  await acceptTerms(ctx, account.id, CURRENT_TERMS_VERSION);
  expect(await describeAccount(ctx, account.id)).not.toHaveProperty('termsPending');
  const terms = (await env.identity.consents.history(account.id)).filter(
    ({ purpose }) => purpose === 'terms',
  );
  expect(terms).toHaveLength(2);
});
