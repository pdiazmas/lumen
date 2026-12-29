import { CONFIRMATION_TTL_SECONDS } from '../confirmation';
import { DEVICE, PHONE, setupIdentity, signUp } from '../testing';

const BROWSER = { name: 'Navegador', platform: 'web' as const };
const PASSWORD = 'una frase larga y rara';

describe('el móvil como autenticador (D-290)', () => {
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  const principalOf = async ({ tokens }: { tokens: { accessToken: string } }) =>
    (await env.identity.sessions.authenticate(tokens.accessToken))!;
  /** Entra con el código del correo o del teléfono. */
  const enter = async (device: typeof BROWSER | typeof DEVICE = BROWSER) => {
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    return env.identity.access.verifyCode({ challengeId, code: env.sender.lastCode(), device });
  };
  const claim = (requestId: string) => env.identity.access.claimApproval(requestId);
  /** El navegador, dentro con el móvil. */
  const link = async (me: Awaited<ReturnType<typeof principalOf>>) => {
    const { requestId, code } = await env.identity.approvals.askToEnter('Navegador');
    await env.identity.approvals.approveLink(me, { code });
    const claimed = await claim(requestId);
    if (claimed.status !== 'approved' || claimed.result?.status !== 'authenticated')
      throw new Error('se esperaba sesión');
    return claimed.result;
  };
  let phone: Awaited<ReturnType<typeof principalOf>>;

  afterEach(() => env.close());
  beforeEach(async () => {
    env = await setupIdentity();
    phone = await principalOf(await signUp(env));
  });

  test('entrar en el navegador con el código que lee el móvil, una sola vez', async () => {
    const { requestId, code } = await env.identity.approvals.askToEnter('Navegador');
    expect(await claim(requestId)).toEqual({ status: 'waiting' });
    expect(await env.identity.approvals.findLink(phone, code)).toMatchObject({
      kind: 'login',
      deviceName: 'Navegador',
    });
    // Hasta que se aprueba no es de nadie: no sale entre lo pendiente.
    expect(await env.identity.approvals.pending(phone)).toEqual([]);
    await env.identity.approvals.approveLink(phone, { code, chats: 'cifrado' });
    await expect(env.identity.approvals.approveLink(phone, { code })).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });

    const claimed = await claim(requestId);
    expect(claimed).toMatchObject({
      status: 'approved',
      chats: 'cifrado',
      result: { status: 'authenticated', account: { id: phone.accountId } },
    });
    await expect(claim(requestId)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
    const open = await env.identity.sessions.list(phone);
    expect(open.map((s) => s.platform).sort()).toEqual(['ios', 'web']);
  });

  test('la sesión abierta con el móvil no vale para lo delicado hasta confirmar con un código', async () => {
    const browser = await principalOf(await link(phone));
    await expect(env.identity.confirmation.assertRecent(browser)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });
    // Ni basta con el mismo móvil: quien lo tenga desbloqueado se lo aprobaría todo a sí mismo.
    await expect(env.identity.approvals.askConfirmation(browser)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const { challengeId } = await env.identity.confirmation.start(browser);
    await env.identity.confirmation.confirm(browser, challengeId, env.sender.lastCode());
    await env.identity.confirmation.assertRecent(browser);
    await env.identity.approvals.askConfirmation(browser);
  });

  test('caduca a los cinco minutos, y cerrar el móvil anula lo que aprobó', async () => {
    const late = await env.identity.approvals.askToEnter('Navegador');
    env.clock.advance(5 * 60 + 1);
    await expect(
      env.identity.approvals.approveLink(phone, { code: late.code }),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
    await expect(claim(late.requestId)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });

    const { requestId, code } = await env.identity.approvals.askToEnter('Navegador');
    await env.identity.approvals.approveLink(phone, { code });
    await env.identity.sessions.close(phone, phone.sessionId);
    await expect(claim(requestId)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  test('un navegador no aprueba nada ni ve lo que hay por aprobar', async () => {
    const signedIn = await enter();
    if (signedIn.status !== 'authenticated') throw new Error('se esperaba sesión');
    const browser = await principalOf(signedIn);
    const { id } = await askedBy(browser);
    expect(await env.identity.approvals.pending(browser)).toEqual([]);
    const { code } = await env.identity.approvals.askToEnter('Otro');
    const refused = { code: 'FORBIDDEN' };
    await expect(env.identity.approvals.approveLink(browser, { code })).rejects.toMatchObject(
      refused,
    );
    await expect(env.identity.approvals.decide(browser, id, 10)).rejects.toMatchObject(refused);
  });

  const askedBy = async (browser: typeof phone) => {
    const { number, requestId } = await env.identity.approvals.askConfirmation(browser);
    const [asked] = await env.identity.approvals.pending(phone);
    return { id: asked!.id, number, requestId };
  };

  describe('con los dos pasos', () => {
    beforeEach(() => env.identity.secondFactor.enable(phone.accountId, { password: PASSWORD }));
    const ask = async () => {
      const pending = await enter();
      if (pending.status !== 'second_factor_required') throw new Error('se esperaban dos pasos');
      const asked = await env.identity.approvals.askSecondFactor(pending.pendingId);
      const [seen] = await env.identity.approvals.pending(phone);
      return { ...asked, pendingId: pending.pendingId, id: seen!.id };
    };

    test('el móvil sustituye a la contraseña con el número que enseña el navegador', async () => {
      const asked: string[] = [];
      env.identity.approvals.onAsked = (accountId) => asked.push(accountId);
      const { id, number, requestId, pendingId } = await ask();
      expect(asked).toEqual([phone.accountId]);
      const notices = await env.identity.center.notices!(phone);
      expect(notices.map((n) => n.kind)).toContain('seguridad.approval');

      await env.identity.approvals.decide(phone, id, number);
      const claimed = await claim(requestId);
      expect(claimed).toMatchObject({ result: { status: 'authenticated' } });
      expect(await env.identity.approvals.pending(phone)).toEqual([]);
      // El paso intermedio queda gastado: la contraseña no abre otra sesión con él.
      await expect(
        env.identity.access.completeSecondFactor(pendingId, PASSWORD),
      ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
    });

    test('un número que no es, o decir que no, la rechaza; la contraseña sigue valiendo', async () => {
      const first = await ask();
      const wrong = first.number === 99 ? 10 : first.number + 1;
      await expect(env.identity.approvals.decide(phone, first.id, wrong)).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
      await expect(
        env.identity.approvals.decide(phone, first.id, first.number),
      ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
      expect(await claim(first.requestId)).toEqual({ status: 'denied' });

      const second = await env.identity.approvals.askSecondFactor(first.pendingId);
      const [seen] = await env.identity.approvals.pending(phone);
      await env.identity.approvals.decide(phone, seen!.id, null);
      expect(await claim(second.requestId)).toEqual({ status: 'denied' });
      await expect(
        env.identity.access.completeSecondFactor(first.pendingId, PASSWORD),
      ).resolves.toMatchObject({ status: 'authenticated' });
    });

    test('sin ningún móvil dentro se dice, y otra cuenta no puede aprobarla', async () => {
      const { id, number } = await ask();
      const other = await principalOf(await signUp(env, DEVICE, '+34600111222'));
      await expect(env.identity.approvals.decide(other, id, number)).rejects.toMatchObject({
        code: 'CHALLENGE_EXPIRED',
      });
      await env.identity.sessions.close(phone, phone.sessionId);
      await expect(ask()).rejects.toMatchObject({ code: 'CONFLICT' });
    });
  });

  test('confirma desde el móvil una acción delicada del navegador', async () => {
    const signedIn = await enter();
    if (signedIn.status !== 'authenticated') throw new Error('se esperaba sesión');
    const browser = await principalOf(signedIn);
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const { id, number, requestId } = await askedBy(browser);
    await env.identity.approvals.decide(phone, id, number);
    expect(await claim(requestId)).toEqual({ status: 'approved', result: null, chats: null });
    await env.identity.confirmation.assertRecent(browser);
    // El móvil no se confirma a sí mismo.
    await expect(env.identity.confirmation.assertRecent(phone)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });
    await expect(env.identity.approvals.askConfirmation(phone)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  test('lo caducado se borra', async () => {
    await env.identity.approvals.askToEnter('Navegador');
    env.clock.advance(5 * 60 + 1);
    await env.identity.retention.purgeExpired();
    const { approvals } = await import('../schema');
    expect(await env.identity.ctx.db.select().from(approvals)).toEqual([]);
  });
});
