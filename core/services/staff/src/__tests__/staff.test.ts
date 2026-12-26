import { eq, sql } from 'drizzle-orm';
import { staffSchema } from '../index';
import { closeTestStaff, createTestStaff, enrollMember, VirtualSecurityKey } from '../testing';

afterEach(closeTestStaff);

const ACCOUNT = '00000000-0000-7000-8000-000000000001';
const request = {
  accountId: ACCOUNT,
  caseRef: 'M-12',
  justification: 'Revisar la denuncia por suplantación del caso M-12.',
};

async function team() {
  const env = await createTestStaff();
  const boss = await enrollMember(env.staff, await env.staff.keys.bootstrapInvite('Rosa F.'));
  const invite = await env.staff.keys.invite(boss.memberId, {
    name: 'Núria V.',
    role: 'moderacion',
  });
  const mod = await enrollMember(env.staff, invite);
  return { ...env, boss, mod };
}

describe('acceso del personal (SEC-21, SEC-36, TRV-22)', () => {
  it('solo hay invitación de arranque mientras no hay nadie', async () => {
    const { staff } = await team();
    await expect(staff.keys.bootstrapInvite('Otra')).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('exige llave física con verificación: rechaza passkeys sincronizadas', async () => {
    const { staff, boss } = await team();
    const invite = await staff.keys.invite(boss.memberId, { name: 'Jordi M.', role: 'fraude' });
    const { challengeId, options } = await staff.keys.enrollOptions(invite);
    expect(options).toMatchObject({
      authenticatorSelection: {
        authenticatorAttachment: 'cross-platform',
        userVerification: 'required',
      },
    });
    const synced = new VirtualSecurityKey({ synced: true });
    await expect(
      staff.keys.enroll(invite, challengeId, await synced.register(options)),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('la invitación vale una vez y la llave de otro origen no entra', async () => {
    const { staff, boss } = await team();
    const invite = await staff.keys.invite(boss.memberId, {
      name: 'Carla R.',
      role: 'verificacion',
    });
    await enrollMember(staff, invite);
    await expect(staff.keys.enrollOptions(invite)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const phishing = new VirtualSecurityKey({ origin: 'https://lumen-admin.example.net' });
    const second = await staff.keys.invite(boss.memberId, { name: 'Pep', role: 'soporte' });
    const { challengeId, options } = await staff.keys.enrollOptions(second);
    await expect(
      staff.keys.enroll(second, challengeId, await phishing.register(options)),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('la sesión caduca a los 30 minutos sin uso y al cerrarla', async () => {
    const { staff, clock, mod } = await team();
    expect(mod.principal.permissions).toEqual(['moderation', 'users']);
    clock.offsetMs = 31 * 60_000;
    expect(await staff.sessions.authenticate(mod.token)).toBeNull();
    clock.offsetMs = 0;
    const { token } = await staff.sessions.open(mod.memberId);
    await staff.sessions.close(token);
    expect(await staff.sessions.authenticate(token)).toBeNull();
  });

  it('el acceso a un caso se concede solo si hay caso abierto y caduca', async () => {
    const { staff, clock, mod } = await team();
    await expect(
      staff.grants.request(mod.principal, { ...request, scope: 'caso' }, false),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const grant = await staff.grants.request(mod.principal, { ...request, scope: 'caso' }, true);
    expect(grant).toMatchObject({ status: 'activo', approvedBy: null });
    expect(await staff.grants.active(mod.memberId, ACCOUNT, 'caso')).not.toBeNull();
    clock.offsetMs = 16 * 60_000;
    expect(await staff.grants.active(mod.memberId, ACCOUNT, 'caso')).toBeNull();
  });

  it('el acceso al contacto lo aprueba otra persona de seguridad', async () => {
    const { staff, mod, boss } = await team();
    const grant = await staff.grants.request(
      mod.principal,
      { ...request, scope: 'contacto' },
      true,
    );
    expect(grant.status).toBe('pendiente');
    await expect(staff.grants.decide(mod.principal, grant.id, true)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(staff.grants.require(mod.memberId, ACCOUNT, 'contacto')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const approved = await staff.grants.decide(boss.principal, grant.id, true);
    expect(approved).toMatchObject({ status: 'activo', approvedBy: { name: 'Rosa F.' } });
    expect((await staff.grants.list(boss.memberId)).pending).toHaveLength(0);
  });

  it('el registro guarda cada acción con la persona seudonimizada y no se puede tocar', async () => {
    const { staff, mod, db } = await team();
    await staff.grants.request(mod.principal, { ...request, scope: 'caso' }, true);
    const page = await staff.audit.page({ days: 1, text: ACCOUNT });
    expect(page.intact).toBe(true);
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({
      action: 'Acceso a un caso',
      caseRef: 'M-12',
      approvedBy: 'Automático',
      staff: { name: 'Núria V.' },
    });
    expect(page.entries[0]!.subject).not.toContain(ACCOUNT);
    await expect(db.execute(sql`update staff.audit set action = 'nada'`)).rejects.toThrow();
    await expect(db.execute(sql`delete from staff.audit`)).rejects.toThrow();
  });

  it('una línea insertada a mano rompe la cadena', async () => {
    const { staff, db } = await team();
    await db.execute(sql`insert into staff.audit (at, action, mac) values (now(), 'falsa', 'abc')`);
    expect(await staff.audit.verify()).toBe(false);
  });

  it('las líneas ya firmadas valen con esta versión: si falla, el cambio invalida el registro entero (SOL-02)', async () => {
    const { staff, db } = await createTestStaff({ master: new Uint8Array(32).fill(7) });
    // Firmadas en la ronda 9. No se regeneran: lo que se firma se cambia en dos despliegues (D-190).
    await db.insert(staffSchema.audit).values([
      {
        at: new Date('2026-12-20T10:00:00Z'),
        action: 'Ver cuenta',
        subject: 's1',
        caseRef: 'M-12',
        mac: 'eb8973f4c2f2732a00708e8c85eeb2636e9dbb644f02abfa546e41508e599d8f',
      },
      {
        at: new Date('2026-12-25T09:00:00Z'),
        action: 'Buscar cuentas',
        listed: ['s1', 's2'],
        mac: 'ffb8b3aa5bdd943e4c606e770e98e6ea7a96528285671eb4b9482912a4de52a6',
      },
    ]);
    expect(await staff.audit.verify()).toBe(true);
  });

  it('la baja de un miembro le cierra las sesiones y nadie se da de baja a sí mismo (SEG-52)', async () => {
    const { staff, db, boss, mod } = await team();
    await expect(staff.team.disable(boss.memberId, boss.memberId)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await staff.team.disable(boss.memberId, mod.memberId);
    expect(await staff.sessions.authenticate(mod.token)).toBeNull();
    const login = await staff.keys.loginOptions();
    await expect(
      staff.keys.verifyLogin(login.challengeId, await mod.key.sign(login.options)),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect((await staff.team.list()).map((m) => [m.name, m.active])).toEqual([
      ['Rosa F.', true],
      ['Núria V.', false],
    ]);
    // De su llave no queda nada (RIN-04).
    const keys = await db.select().from(staffSchema.securityKeys);
    expect(keys.map((key) => key.memberId)).toEqual([boss.memberId]);
  });
});

describe('doble control del personal (SEG-52)', () => {
  const DAY = 24 * 60 * 60_000;

  async function twoGuards() {
    const env = await createTestStaff({ dualControl: true });
    const { staff, clock } = env;
    const rosa = await enrollMember(staff, await staff.keys.bootstrapInvite('Rosa F.'));
    // Con una sola persona de seguridad no hay a quién pedir la aprobación.
    const first = await staff.keys.inviteWithApproval(rosa.memberId, {
      name: 'Marc T.',
      role: 'seguridad',
    });
    expect(first.needsApproval).toBe(false);
    const marc = await enrollMember(staff, first.invite);
    return { ...env, staff, clock, rosa, marc, DAY };
  }

  it('un cierre no lo aprueba quien invitó a quien lo propone ni alguien recién llegado, y si falla sigue pendiente (SEG-56)', async () => {
    const { staff, clock, rosa, marc } = await twoGuards();
    const about = { kind: 'cierre' as const, targetId: 'caso-1', accountId: ACCOUNT };
    const waiting = async () => (await staff.proposals.pending('cierre')).get('caso-1');
    const broken = () => Promise.reject(new Error('identidad caída'));
    await expect(staff.proposals.propose(marc.principal, about, broken)).rejects.toThrow();
    expect(await waiting()).toBeUndefined();

    await staff.proposals.propose(marc.principal, about);
    const { id } = (await waiting())!;
    const approve = (who: typeof marc.principal, apply: () => Promise<void>) =>
      staff.proposals.answer(who, 'cierre', 'caso-1', { id, approve: true }, apply);
    const done = jest.fn(async () => undefined);
    await expect(approve(rosa.principal, done)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    clock.offsetMs = 8 * DAY;
    const invited = await staff.keys.inviteWithApproval(rosa.memberId, {
      name: 'Ana P.',
      role: 'operaciones',
    });
    await staff.keys.approveInvite(marc.memberId, invited.id);
    const ana = await enrollMember(staff, invited.invite);
    await expect(approve(ana.principal, done)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(done).not.toHaveBeenCalled();
    clock.offsetMs = 16 * DAY;
    await expect(approve(ana.principal, broken)).rejects.toThrow('identidad caída');
    expect((await waiting())?.id).toBe(id);
    await approve(ana.principal, done);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('nadie se quita la marca de su propia cuenta (PER-14)', async () => {
    const { staff, rosa, marc } = await twoGuards();
    await staff.team.setOwnAccount(rosa.memberId, marc.memberId, ACCOUNT);
    await expect(
      staff.team.setOwnAccount(marc.memberId, marc.memberId, null),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await staff.team.ownership(marc.memberId))(ACCOUNT)).toBe(true);
  });

  it('con dos personas de seguridad, una invitación no sirve hasta que la aprueba la otra', async () => {
    const { staff, clock, rosa, marc } = await twoGuards();
    const created = await staff.keys.inviteWithApproval(rosa.memberId, {
      name: 'Ana P.',
      role: 'operaciones',
    });
    expect(created.needsApproval).toBe(true);
    await expect(staff.keys.enrollOptions(created.invite)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(staff.keys.approveInvite(rosa.memberId, created.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await staff.keys.pendingInvites(marc.memberId)).toMatchObject([
      { name: 'Ana P.', invitedBy: 'Rosa F.', approved: false, canApprove: true },
    ]);
    // Recién llegado, Marc ni aprueba ni puede quitar de en medio a quien le invitó (PER-04).
    await expect(staff.keys.approveInvite(marc.memberId, created.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(staff.team.disable(marc.memberId, rosa.memberId)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    clock.offsetMs = 8 * DAY;
    const later = await staff.keys.inviteWithApproval(rosa.memberId, {
      name: 'Ana P.',
      role: 'operaciones',
    });
    await staff.keys.approveInvite(marc.memberId, later.id);
    await enrollMember(staff, later.invite);
    // Sin Rosa, las invitaciones de Marc siguen esperando a otra persona.
    await staff.team.disable(marc.memberId, rosa.memberId);
    expect(
      await staff.keys.inviteWithApproval(marc.memberId, { name: 'Títere', role: 'seguridad' }),
    ).toMatchObject({ needsApproval: true });
  });

  it('nadie aprueba el acceso de quien invitó o le invitó, ni recién llegado', async () => {
    const { staff, clock, db, rosa, marc } = await twoGuards();
    const created = await staff.keys.inviteWithApproval(rosa.memberId, {
      name: 'Ana P.',
      role: 'operaciones',
    });
    // Ana entró antes de que Marc llegara: la aprobación no hacía falta.
    await db
      .update(staffSchema.invites)
      .set({ approvedBy: marc.memberId })
      .where(eq(staffSchema.invites.id, created.id));
    const ana = await enrollMember(staff, created.invite);
    const ask = () => staff.grants.request(ana.principal, { ...request, scope: 'contacto' }, true);

    // Rosa invitó a Ana: no vale. Marc acaba de llegar: tampoco, todavía.
    const grant = await ask();
    await expect(staff.grants.decide(rosa.principal, grant.id, true)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(staff.grants.decide(marc.principal, grant.id, true)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    // Rechazar sí puede cualquiera de los dos.
    await staff.grants.decide(rosa.principal, grant.id, false);

    clock.offsetMs = 8 * DAY;
    const later = await ask();
    const fresh = await staff.keys.loginOptions();
    await staff.keys.verifyLogin(fresh.challengeId, await marc.key.sign(fresh.options));
    const session = await staff.sessions.open(marc.memberId);
    const marcNow = (await staff.sessions.authenticate(session.token))!;
    const approved = await staff.grants.decide(marcNow, later.id, true);
    expect(approved).toMatchObject({ status: 'activo', approvedBy: { name: 'Marc T.' } });
  });
});
