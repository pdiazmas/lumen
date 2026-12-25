import { closeTestStaff, createTestStaff, enrollMember, VirtualSecurityKey } from '../testing';

afterEach(closeTestStaff);

type Env = Awaited<ReturnType<typeof createTestStaff>>;

/** Toca `key` y devuelve lo que manda el navegador para confirmar. */
async function touch({ staff }: Env, key: VirtualSecurityKey) {
  const { challengeId, options } = await staff.keys.loginOptions();
  return [challengeId, await key.sign(options)] as const;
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

    await staff.keys.removeOwn(rosa.memberId, rosa.key.id);
    await expect(staff.keys.verifyLogin(...(await touch(env, rosa.key)))).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(staff.keys.removeOwn(rosa.memberId, spare.id)).rejects.toMatchObject({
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
    await expect(staff.keys.removeOwn(rosa.memberId, nuria.key.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const { invite } = await staff.keys.addOwn(rosa.memberId, ...(await touch(env, rosa.key)));
    // No es una invitación de las que se aprueban en Personal.
    expect(await staff.keys.pendingInvites(rosa.memberId)).toEqual([]);
    clock.offsetMs += 11 * 60_000;
    await expect(staff.keys.enrollOptions(invite)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await addSpare(env, rosa);
    await addSpare(env, rosa);
    await expect(
      staff.keys.addOwn(rosa.memberId, ...(await touch(env, rosa.key))),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
