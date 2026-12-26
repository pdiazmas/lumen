import { closeTestStaff, createTestStaff, enrollMember, VirtualSecurityKey } from '../testing';

afterEach(closeTestStaff);

type Env = Awaited<ReturnType<typeof createTestStaff>>;

/** Toca `key` y devuelve lo que manda el navegador para confirmar. */
async function touch({ staff }: Env, key: VirtualSecurityKey) {
  const { challengeId, options } = await staff.keys.loginOptions();
  return [challengeId, await key.sign(options)] as const;
}
async function removal(env: Env, key: VirtualSecurityKey, token: string) {
  const [challengeId, response] = await touch(env, key);
  return { token, challengeId, response };
}
async function addSpare(env: Env, me: Awaited<ReturnType<typeof enrollMember>>) {
  const { invite } = await env.staff.keys.addOwn(me.memberId, ...(await touch(env, me.key)));
  const spare = new VirtualSecurityKey();
  const { challengeId, options } = await env.staff.keys.enrollOptions(invite);
  await env.staff.keys.enroll(invite, challengeId, await spare.register(options));
  return spare;
}

describe('llave de reserva (PER-13)', () => {
  let env: Env;
  let rosa: Awaited<ReturnType<typeof enrollMember>>;
  beforeEach(async () => {
    // Con doble control tampoco hay que aprobarla: no entra nadie nuevo.
    env = await createTestStaff({ dualControl: true });
    rosa = await enrollMember(env.staff, await env.staff.keys.bootstrapInvite('Rosa F.'));
  });

  test('la segunda llave entra como la misma persona y permite retirar la perdida', async () => {
    const { staff } = env;
    const spare = await addSpare(env, rosa);
    expect(await staff.team.list()).toHaveLength(1);
    expect(await staff.keys.verifyLogin(...(await touch(env, spare)))).toBe(rosa.memberId);

    const { token: here } = await staff.sessions.open(rosa.memberId);
    const { invite: unused } = await staff.keys.addOwn(rosa.memberId, ...(await touch(env, spare)));
    await staff.keys.removeOwn(rosa.memberId, rosa.key.id, await removal(env, spare, here));
    // Quien tuviera la llave perdida se queda sin sesión y sin el código que hubiera pedido.
    expect(await staff.sessions.authenticate(rosa.token)).toBeNull();
    expect(await staff.sessions.authenticate(here)).not.toBeNull();
    await expect(staff.keys.enrollOptions(unused)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(staff.keys.verifyLogin(...(await touch(env, rosa.key)))).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      staff.keys.removeOwn(rosa.memberId, spare.id, await removal(env, spare, here)),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await staff.keys.list(rosa.memberId)).map((key) => key.id)).toEqual([spare.id]);
  });

  test('hace falta tocar una llave propia, el código dura poco y hay un máximo', async () => {
    const { staff, clock } = env;
    const nuria = await enrollMember(
      staff,
      await staff.keys.invite(rosa.memberId, { name: 'Núria V.', role: 'soporte' }),
    );
    await expect(
      staff.keys.addOwn(rosa.memberId, ...(await touch(env, nuria.key))),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      staff.keys.removeOwn(rosa.memberId, nuria.key.id, await removal(env, rosa.key, rosa.token)),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      staff.keys.removeOwn(rosa.memberId, rosa.key.id, await removal(env, nuria.key, rosa.token)),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const { invite, id } = await staff.keys.addOwn(rosa.memberId, ...(await touch(env, rosa.key)));
    // Ni la anula otra persona.
    await expect(staff.keys.cancelInvite(nuria.memberId, id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // No es una invitación de las que se aprueban en Personal.
    expect(await staff.keys.pendingInvites(rosa.memberId)).toEqual([]);
    clock.offsetMs += 11 * 60_000;
    await expect(staff.keys.enrollOptions(invite)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Un código pedido antes de llegar al máximo tampoco sirve para pasarlo.
    const early = await staff.keys.addOwn(rosa.memberId, ...(await touch(env, rosa.key)));
    await addSpare(env, rosa);
    await addSpare(env, rosa);
    const late = await staff.keys.enrollOptions(early.invite);
    await expect(
      staff.keys.enroll(
        early.invite,
        late.challengeId,
        await new VirtualSecurityKey().register(late.options),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      staff.keys.addOwn(rosa.memberId, ...(await touch(env, rosa.key))),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

test('ni un toque repetido ni una copia de la llave abren el panel (SEC-21)', async () => {
  const env = await createTestStaff();
  const { staff } = env;
  const rosa = await enrollMember(staff, await staff.keys.bootstrapInvite('Rosa F.'));
  const copy = Object.assign(new VirtualSecurityKey(), rosa.key);
  const once = await touch(env, rosa.key);
  await staff.keys.verifyLogin(...once);
  await expect(staff.keys.verifyLogin(...once)).rejects.toMatchObject({
    code: 'CHALLENGE_EXPIRED',
  });
  // La copia va por detrás en el contador de la llave.
  await expect(staff.keys.verifyLogin(...(await touch(env, copy)))).rejects.toMatchObject({
    code: 'INVALID_CREDENTIALS',
  });
});

describe('invitaciones', () => {
  test('una anulada deja de valer y queda en el registro', async () => {
    const { staff } = await createTestStaff();
    const rosa = await enrollMember(staff, await staff.keys.bootstrapInvite('Rosa F.'));
    const request = { name: 'Núria V.', role: 'soporte' as const };
    const lost = await staff.keys.inviteWithApproval(rosa.memberId, request);
    await staff.keys.cancelInvite(rosa.memberId, lost.id);
    await expect(staff.keys.enrollOptions(lost.invite)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(staff.keys.cancelInvite(rosa.memberId, lost.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await staff.keys.pendingInvites(rosa.memberId)).toEqual([]);
  });

  test('con doble control, si la otra persona se va, la consola saca del atasco', async () => {
    const { staff, clock } = await createTestStaff({ dualControl: true });
    const rosa = await enrollMember(staff, await staff.keys.bootstrapInvite('Rosa F.'));
    const security = { name: 'Teo M.', role: 'seguridad' as const };
    const teo = await enrollMember(staff, await staff.keys.invite(rosa.memberId, security));
    await expect(staff.keys.bootstrapInvite('Rescate')).rejects.toMatchObject({ code: 'CONFLICT' });
    clock.offsetMs += 60_000;
    await staff.team.disable(rosa.memberId, teo.memberId);
    const stuck = await staff.keys.invite(rosa.memberId, security);
    await expect(staff.keys.enrollOptions(stuck)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await enrollMember(staff, await staff.keys.bootstrapInvite('Rescate'));
    await expect(staff.keys.bootstrapInvite('Otra')).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
