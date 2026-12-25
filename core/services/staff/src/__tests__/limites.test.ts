import { sql } from 'drizzle-orm';
import { staffSchema } from '../index';
import { closeTestStaff, createTestStaff, enrollMember } from '../testing';

afterEach(closeTestStaff);

const MARTA = '00000000-0000-7000-8000-000000000001';
const LAIA = '00000000-0000-7000-8000-000000000002';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const request = { accountId: MARTA, caseRef: 'M-12', justification: 'Revisar la denuncia M-12.' };

async function team() {
  const env = await createTestStaff();
  const boss = await enrollMember(env.staff, await env.staff.keys.bootstrapInvite('Rosa F.'));
  const join = async (name: string) =>
    enrollMember(
      env.staff,
      await env.staff.keys.invite(boss.memberId, { name, role: 'moderacion' }),
    );
  return { ...env, boss, join, mod: await join('Núria V.') };
}

describe('límites del acceso del personal (SEC-21)', () => {
  it('usar la sesión la mantiene viva, pero nunca más de 8 horas', async () => {
    const { staff, clock, mod } = await team();
    for (let minutes = 20; minutes < 480; minutes += 20) {
      clock.offsetMs = minutes * MINUTE;
      expect(await staff.sessions.authenticate(mod.token)).not.toBeNull();
    }
    clock.offsetMs = 481 * MINUTE;
    expect(await staff.sessions.authenticate(mod.token)).toBeNull();
  });

  it('un acceso vale para quien lo pidió, esa persona y ese alcance', async () => {
    const { staff, mod, join } = await team();
    const other = await join('Pep R.');
    await staff.grants.request(mod.principal, { ...request, scope: 'caso' }, true);
    const active = (member: string, account: string, scope: 'caso' | 'contacto') =>
      staff.grants.active(member, account, scope);
    expect(await active(mod.memberId, MARTA, 'caso')).not.toBeNull();
    expect(await active(other.memberId, MARTA, 'caso')).toBeNull();
    expect(await active(mod.memberId, LAIA, 'caso')).toBeNull();
    expect(await active(mod.memberId, MARTA, 'contacto')).toBeNull();
  });

  it('un acceso al contacto se decide una vez, dura 30 minutos y luego sale como caducado', async () => {
    const { staff, clock, mod, boss } = await team();
    const asked = await staff.grants.request(
      mod.principal,
      { ...request, scope: 'contacto' },
      true,
    );
    await staff.grants.decide(boss.principal, asked.id, true);
    await expect(staff.grants.decide(boss.principal, asked.id, false)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    clock.offsetMs = 31 * MINUTE;
    expect(await staff.grants.active(mod.memberId, MARTA, 'contacto')).toBeNull();
    expect((await staff.grants.list(mod.memberId)).mine[0]).toMatchObject({ status: 'caducado' });
  });

  it('una invitación caduca a las 24 horas', async () => {
    const { staff, clock, boss } = await team();
    const invite = await staff.keys.invite(boss.memberId, { name: 'Pep R.', role: 'soporte' });
    clock.offsetMs = DAY + MINUTE;
    await expect(staff.keys.enrollOptions(invite)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('con todas las llaves perdidas, el rescate da de baja a quien las tenía y entra otra (SIM-01)', async () => {
    const { staff, boss, mod } = await team();
    await expect(staff.keys.bootstrapInvite('Rosa F.')).rejects.toMatchObject({ code: 'CONFLICT' });
    const lost = await staff.keys.invite(boss.memberId, { name: 'Pep R.', role: 'soporte' });
    const half = await staff.keys.bootstrapInvite('Rosa F.', { rescue: true });
    const invite = await staff.keys.bootstrapInvite('Rosa F.', { rescue: true });
    expect(await staff.sessions.authenticate(boss.token)).toBeNull();
    expect(await staff.sessions.authenticate(mod.token)).not.toBeNull();
    for (const old of [lost, half])
      await expect(staff.keys.enrollOptions(old)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { token } = await enrollMember(staff, invite);
    expect(await staff.sessions.authenticate(token)).toMatchObject({
      member: { role: 'seguridad' },
    });
    const { entries } = await staff.audit.page({ days: 1, text: 'rescate' });
    expect(entries).toMatchObject([{ staff: null, action: 'Rescate: baja de Rosa F.' }]);
  });

  it('un reto caduca a los 5 minutos y solo sirve para su invitación', async () => {
    const { staff, clock, mod, boss } = await team();
    const login = await staff.keys.loginOptions();
    const signed = await mod.key.sign(login.options);
    clock.offsetMs = 6 * MINUTE;
    await expect(staff.keys.verifyLogin(login.challengeId, signed)).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });
    const [one, two] = [
      await staff.keys.invite(boss.memberId, { name: 'Pep R.', role: 'soporte' }),
      await staff.keys.invite(boss.memberId, { name: 'Ona P.', role: 'fraude' }),
    ];
    const { challengeId, options } = await staff.keys.enrollOptions(one!);
    await expect(
      staff.keys.enroll(two!, challengeId, await mod.key.register(options)),
    ).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });

  it('el registro solo enseña los días pedidos', async () => {
    const { staff, clock } = await team();
    clock.offsetMs = 3 * DAY;
    expect((await staff.audit.page({ days: 1 })).entries).toHaveLength(0);
    expect((await staff.audit.page({ days: 7 })).entries.length).toBeGreaterThan(0);
  });
});

const caseDecision = {
  action: 'cerrar' as const,
  ground: 'condiciones' as const,
  statement: 'Suplanta a otra persona con sus fotos.',
};
const closing = (accountId: string, targetId = 'caso-1') => ({
  kind: 'cierre' as const,
  targetId,
  accountId,
  decision: caseDecision,
});

describe('limpieza y borrado de cuentas (docs/RETENCION.md)', () => {
  it('la limpieza de cada hora no quita nada vigente; a los 90 días, solo queda lo pendiente', async () => {
    const { staff, clock, db, mod, boss } = await team();
    await staff.grants.request(mod.principal, { ...request, scope: 'caso' }, true);
    await staff.proposals.propose(mod.principal, closing(MARTA, 'pendiente'));
    await staff.proposals.propose(mod.principal, closing(MARTA, 'contestada'));
    const { id } = (await staff.proposals.pending('cierre')).get('contestada')!;
    const answer = { id, approve: false };
    await staff.proposals.answer(
      boss.principal,
      'cierre',
      'contestada',
      answer,
      async () => undefined,
    );
    await staff.sessions.purgeExpired();
    expect(await staff.sessions.authenticate(mod.token)).not.toBeNull();
    expect(await staff.grants.active(mod.memberId, MARTA, 'caso')).not.toBeNull();
    clock.offsetMs = 91 * DAY;
    await staff.sessions.purgeExpired();
    expect(await db.select().from(staffSchema.sessions)).toEqual([]);
    expect(await db.select().from(staffSchema.grants)).toEqual([]);
    expect(await db.select().from(staffSchema.proposals)).toMatchObject([
      { targetId: 'pendiente' },
    ]);
  });

  it('al borrar una cuenta se van sus accesos y propuestas, y los de nadie más', async () => {
    const { staff, db, mod } = await team();
    for (const accountId of [MARTA, LAIA]) {
      await staff.grants.request(mod.principal, { ...request, accountId, scope: 'caso' }, true);
      await staff.proposals.propose(mod.principal, closing(accountId, accountId));
    }
    await staff.purgeAccount(MARTA);
    expect(await db.select().from(staffSchema.grants)).toMatchObject([{ accountId: LAIA }]);
    expect(await db.select().from(staffSchema.proposals)).toMatchObject([{ accountId: LAIA }]);
  });
});

describe('bajas, rescate y registro (PER-05 a PER-18)', () => {
  it('la baja anula las invitaciones de esa persona y sus peticiones', async () => {
    const { staff, mod, boss } = await team();
    const pep = await enrollMember(
      staff,
      await staff.keys.invite(boss.memberId, { name: 'Pep R.', role: 'seguridad' }),
    );
    const invite = await staff.keys.invite(pep.memberId, {
      name: 'Pep otra vez',
      role: 'seguridad',
    });
    const asked = await staff.grants.request(
      mod.principal,
      { ...request, scope: 'contacto' },
      true,
    );
    await staff.team.disable(boss.memberId, pep.memberId);
    await expect(staff.keys.enrollOptions(invite)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Quien ya no está no da de baja a nadie, aunque su petición llegara a la vez.
    await expect(staff.team.disable(pep.memberId, boss.memberId)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await staff.team.disable(boss.memberId, mod.memberId);
    expect((await staff.grants.list(boss.memberId)).pending).toEqual([]);
    await expect(staff.grants.decide(boss.principal, asked.id, true)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('sin nadie de seguridad en activo, la consola puede rescatar el panel', async () => {
    const { staff, db, boss } = await team();
    await expect(staff.keys.bootstrapInvite('Rescate')).rejects.toMatchObject({ code: 'CONFLICT' });
    await db.update(staffSchema.members).set({ active: false });
    const rescued = await enrollMember(staff, await staff.keys.bootstrapInvite('Rescate'));
    expect(rescued.principal.member.role).toBe('seguridad');
    expect(rescued.memberId).not.toBe(boss.memberId);
  });

  it('una petición de contacto necesita un caso abierto y caduca al día', async () => {
    const { staff, clock, mod, boss } = await team();
    const contact = { ...request, scope: 'contacto' as const };
    await expect(staff.grants.request(mod.principal, contact, false)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect((await staff.audit.page({ days: 1 })).entries[0]).toMatchObject({
      action: 'Acceso denegado: sin caso abierto',
      caseRef: 'M-12',
    });
    const asked = await staff.grants.request(mod.principal, contact, true);
    // Pedida otra vez porque se cortó la red, sigue siendo la misma (CON-07).
    expect(await staff.grants.request(mod.principal, contact, true)).toEqual(asked);
    clock.offsetMs = 25 * 60 * MINUTE;
    await expect(staff.grants.decide(boss.principal, asked.id, true)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('si falla el registro, la acción no se hace', async () => {
    const { staff, db, mod, boss } = await team();
    await db.execute(sql`alter table staff.audit add constraint falla check (seq < 0) not valid`);
    await expect(staff.team.disable(boss.memberId, mod.memberId)).rejects.toThrow();
    expect(await staff.sessions.authenticate(mod.token)).not.toBeNull();
  });

  it('el registro se busca y se pasa de página, y nota que falta el final', async () => {
    const { staff, db, mod, boss } = await team();
    await staff.team.disable(boss.memberId, mod.memberId);
    const record = { memberId: boss.memberId, action: 'Búsqueda de usuarios' };
    for (let i = 0; i < 205; i++) await staff.audit.record(record);
    const first = await staff.audit.page({ days: 1 });
    expect(first.entries).toHaveLength(200);
    const rest = await staff.audit.page({ days: 1, before: first.next! });
    expect(rest).toMatchObject({ next: null, intact: true });
    const found = await staff.audit.page({ days: 1, text: 'baja del personal' });
    expect(found.entries.map((e) => e.action)).toEqual(['Baja del personal: Núria V.']);

    const { seq } = await staff.audit.check();
    await db.execute(sql`alter table staff.audit disable trigger user`);
    await db.execute(sql`delete from staff.audit where seq = ${seq}`);
    expect(await staff.audit.verify()).toBe(false);
    await expect(staff.audit.check()).rejects.toThrow('no está intacto');
  });

  it('un reinicio repasa solo lo nuevo; las líneas antiguas, una vez al día (GRA-03)', async () => {
    const { staff, db, clock, mod, boss, restart } = await team();
    await staff.team.disable(boss.memberId, mod.memberId);
    const { seq } = await staff.audit.check();
    await db.execute(sql`alter table staff.audit disable trigger user`);
    await db.execute(sql`update staff.audit set action = 'Otra cosa' where seq < ${seq}`);
    expect(await restart().audit.check()).toMatchObject({ seq });
    // Cambiar a mano la fecha del último repaso no lo retrasa: va firmada.
    await db.execute(sql`update staff.audit_check set at = at + interval '1 day'`);
    await expect(restart().audit.check()).rejects.toThrow('no está intacto');
    clock.offsetMs = 86_400_001;
    const { audit } = restart();
    await expect(audit.check()).rejects.toThrow('no está intacto');
    // Y quien mira el registro lo ve, no solo la tarea de cada hora (RED-03).
    expect(await audit.page({ days: 2 })).toMatchObject({ intact: false });
  });

  it('pausar y reanudar un pilar quedan en el registro, con el motivo (TRV-18)', async () => {
    const { staff, boss } = await team();
    await staff.pauses.pause(boss.principal, 'banco', 'Los pagos salen dos veces.');
    await staff.pauses.resume(boss.principal, 'banco');
    const { entries } = await staff.audit.page({ days: 1, text: 'banco' });
    expect(entries.map((e) => [e.staff?.name, e.action])).toEqual([
      ['Rosa F.', 'Fin de la pausa: banco'],
      ['Rosa F.', 'Pilar en pausa: banco. Los pagos salen dos veces.'],
    ]);
  });

  it('una llave ya registrada no sirve para otra persona', async () => {
    const { staff, boss, mod } = await team();
    const invite = await staff.keys.invite(boss.memberId, { name: 'Pep R.', role: 'soporte' });
    await expect(enrollMember(staff, invite, mod.key)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
