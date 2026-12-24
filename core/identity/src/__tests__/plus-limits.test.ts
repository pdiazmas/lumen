import {
  INVITE_REWARD_MAX,
  INVITE_WINDOW_DAYS,
  PLUS_PRODUCTS,
  simulatedReceipt,
} from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { accounts } from '../schema';
import { DEVICE, setupIdentity, signUp } from '../testing';

const DAY = 86_400;
const buy = (tier: 'plus' | 'total') => ({
  tier,
  purchase: { platform: 'ios' as const, receipt: simulatedReceipt(PLUS_PRODUCTS[tier]) },
});

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
beforeEach(async () => {
  env = await setupIdentity();
});
afterEach(() => env.close());

describe('LUMEN Plus: justo en el límite (NUC-21)', () => {
  test('cancelado, dura hasta el último segundo pagado y ni uno más', async () => {
    const { account } = await signUp(env);
    const { plus } = env.identity;
    await plus.subscribe(account.id, buy('plus'));
    await plus.cancel(account.id);
    env.clock.advance(30 * DAY - 1);
    expect(await plus.status(account.id)).toMatchObject({ tier: 'plus', trial: true });
    env.clock.advance(1);
    expect(await plus.status(account.id)).toMatchObject({ tier: 'gratis', trial: false });
    expect(await plus.tiers([account.id])).toEqual({});
  });

  test('la segunda suscripción dura 30 días y no da otro mes gratis', async () => {
    const { account } = await signUp(env);
    const { plus } = env.identity;
    await plus.subscribe(account.id, buy('plus'));
    await plus.cancel(account.id);
    env.clock.advance(40 * DAY);
    const again = await plus.subscribe(account.id, buy('plus'));
    expect(again.trial).toBe(false);
    expect(new Date(again.renewsAt!).getTime() - env.clock.now().getTime()).toBe(30 * DAY * 1000);
  });

  test('cancelar dos veces no alarga nada, y volver antes de que acabe conserva la fecha', async () => {
    const { account } = await signUp(env);
    const { plus } = env.identity;
    const first = await plus.subscribe(account.id, buy('plus'));
    env.clock.advance(35 * DAY);
    const cancelled = await plus.cancel(account.id);
    env.clock.advance(5 * DAY);
    expect(await plus.cancel(account.id)).toEqual(cancelled);
    expect(new Date(cancelled.endsAt!).getTime() - new Date(first.renewsAt!).getTime()).toBe(
      30 * DAY * 1000,
    );
    const back = await plus.subscribe(account.id, buy('plus'));
    expect(back).toMatchObject({ renewsAt: cancelled.endsAt, endsAt: null, trial: false });
  });

  test('cancelar sin suscripción no da nada, y el nivel es de cada cuenta', async () => {
    const marta = (await signUp(env)).account.id;
    const adrian = (await signUp(env, DEVICE, '+34600000002')).account.id;
    const { plus } = env.identity;
    expect(await plus.cancel(marta)).toMatchObject({ tier: 'gratis', trialAvailable: true });
    await plus.subscribe(marta, buy('plus'));
    await plus.subscribe(adrian, buy('total'));
    await plus.cancel(adrian);
    expect(await plus.status(marta)).toMatchObject({ tier: 'plus', endsAt: null });
    expect(await plus.tiers([marta, adrian])).toEqual({ [marta]: 'plus', [adrian]: 'total' });
    expect(await plus.tiers([])).toEqual({});
  });
});

describe('invitaciones: justo en el límite (TRV-13)', () => {
  async function person(username: string, phone: string) {
    const { account } = await signUp(env, DEVICE, phone);
    await env.identity.usernames.set(account.id, { username, displayName: username });
    return account.id;
  }

  test('la invitación vale hasta cumplirse el séptimo día', async () => {
    await person('marta', '+34600000101');
    const jordi = await person('jordi', '+34600000102');
    const aina = await person('aina', '+34600000103');
    env.clock.advance(INVITE_WINDOW_DAYS * DAY);
    await env.identity.invitations.accept(jordi, 'marta');
    env.clock.advance(1);
    await expect(env.identity.invitations.accept(aina, 'marta')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('se pagan como mucho veinte, a las primeras verificadas', async () => {
    const marta = await person('marta', '+34600000100');
    for (let i = 0; i <= INVITE_REWARD_MAX; i++) {
      const id = await person(`amiga${i}`, `+346000002${String(i).padStart(2, '0')}`);
      await env.identity.invitations.accept(id, 'marta');
      await env.identity.ctx.db
        .update(accounts)
        .set({ verification: 'approved' })
        .where(eq(accounts.id, id));
      env.clock.advance(1);
    }
    const { invitations } = await env.identity.invitations.mine(marta);
    expect(invitations).toHaveLength(21);
    expect(invitations[0]).toMatchObject({ profile: { username: 'amiga20' }, rewardCents: 0 });
    expect(invitations.filter((i) => i.rewardCents === 500)).toHaveLength(20);
  });

  test('cada persona ve solo sus invitaciones y sin @usuario no hay código', async () => {
    await person('marta', '+34600000101');
    const jordi = await person('jordi', '+34600000102');
    await env.identity.invitations.accept(jordi, 'marta');
    const nameless = (await signUp(env, DEVICE, '+34600000103')).account.id;
    expect((await env.identity.invitations.mine(jordi)).invitations).toEqual([]);
    expect((await env.identity.invitations.mine(nameless)).code).toBeNull();
  });
});
