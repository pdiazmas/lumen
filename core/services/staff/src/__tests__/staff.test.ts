import { sql } from 'drizzle-orm';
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
    const page = await staff.audit.page(1, ACCOUNT);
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
});
