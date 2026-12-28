import type { Citas } from '@lumen/citas';
import { enrollMember } from '@lumen/staff/testing';
import { CITAS } from '../citas/tokens';
import { citasAppHarness } from '../testing/citas-app';

describe('soporte con historial y cola del panel (TRV-08, TRV-22)', () => {
  const { start, http, user, staff, staffAuth, verify, inheritRemoval, service } =
    citasAppHarness();

  test('la persona abre un caso, soporte contesta desde el panel y le llega el aviso', async () => {
    await start('', { moderation: true, support: true, banco: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const opened = await http()
      .post('/v1/support/cases')
      .set(marta.auth)
      .send({ topic: 'nucleo', subject: 'No me llega el código', text: 'Lo he pedido tres veces.' })
      .expect(201);
    expect(opened.body).toMatchObject({ ref: 'S-1', awaiting: 'equipo' });
    await http().get(`/v1/support/cases/${opened.body.id}`).set(laia.auth).expect(404);
    // Con la cuenta congelada también se puede pedir ayuda (NUC-25).
    await http()
      .put('/v1/account/second-factor')
      .set(laia.auth)
      .send({ password: 'castillo-gardeny-1' })
      .expect(204);
    await http().post('/v1/account/freeze').set(laia.auth).expect(204);
    await http().get('/v1/support/cases').set(laia.auth).expect(200, []);

    const boss = await enrollMember(staff(), await staff().keys.bootstrapInvite('Rosa F.'));
    const agent = await enrollMember(
      staff(),
      await staff().keys.invite(boss.memberId, { name: 'Núria Vidal', role: 'soporte' }),
    );
    const bossAuth = { Authorization: `Bearer ${boss.token}` };
    const auth = { Authorization: `Bearer ${agent.token}` };
    await http().get('/v1/admin/support/cases').set(bossAuth).expect(403);
    const queue = await http().get('/v1/admin/support/cases').set(auth).expect(200);
    // La cola de pedidos que no llegaron es también solo de soporte (SEG-28).
    await http().get('/v1/admin/support/order-claims').set(bossAuth).expect(403);
    const claims = await http().get('/v1/admin/support/order-claims').set(auth).expect(200);
    expect(claims.body).toEqual([]);
    await http()
      .post(`/v1/admin/support/order-claims/${opened.body.id}`)
      .set(auth)
      .send({ refund: true })
      .expect(404);
    // Denegar sin decir por qué no se admite (JOR-04).
    await http()
      .post(`/v1/admin/support/order-claims/${opened.body.id}`)
      .set(auth)
      .send({ refund: false })
      .expect(400);
    expect(queue.body).toMatchObject({
      total: 1,
      cases: [{ id: opened.body.id, accountId: marta.accountId, username: 'martasoler' }],
    });
    const read = await http()
      .get(`/v1/admin/support/cases/${opened.body.id}`)
      .set(auth)
      .expect(200);
    const seenAt = read.body.case.updatedAt as string;
    await http()
      .post(`/v1/admin/support/cases/${opened.body.id}/messages`)
      .set(auth)
      .send({ text: 'Hola, Marta. Te lo reenvío ahora.', seenAt })
      .expect(204);
    // Con lo que se leyó antes de contestar no se puede cerrar: hay algo más nuevo.
    await http()
      .post(`/v1/admin/support/cases/${opened.body.id}/resolve`)
      .set(auth)
      .send({ seenAt })
      .expect(409);

    const thread = await http()
      .get(`/v1/support/cases/${opened.body.id}`)
      .set(marta.auth)
      .expect(200);
    expect(thread.body.messages.at(-1)).toMatchObject({ from: 'equipo', staffName: 'Núria' });

    // Antes de llamarla por teléfono, el equipo lo anuncia y su app lo confirma (BAN-31).
    // Sin verificar no entra en Banco y no podría comprobarlo (JOR-06).
    await http().post(`/v1/admin/support/cases/${opened.body.id}/call`).set(auth).expect(403);
    await verify(marta.auth);
    // El aviso sale en Banco: sin cuenta abierta tampoco lo vería (R9A-02).
    await http().post(`/v1/admin/support/cases/${opened.body.id}/call`).set(auth).expect(403);
    await http()
      .post('/v1/banco/account')
      .set(marta.auth)
      .send({ address: 'Carrer Major 1, Lleida', employment: 'estudiante', acceptTerms: true })
      .expect(201);
    const before = await http().get('/v1/banco/security').set(marta.auth).expect(200);
    expect(before.body).toEqual({ heldUntil: null, staffCallSince: null });
    await http().post(`/v1/admin/support/cases/${opened.body.id}/call`).set(bossAuth).expect(403);
    await http().post(`/v1/admin/support/cases/${opened.body.id}/call`).set(auth).expect(204);
    const during = await http().get('/v1/banco/security').set(marta.auth).expect(200);
    expect(during.body.staffCallSince).toEqual(expect.any(String));
    const notices = await http().get('/v1/notices').set(marta.auth).expect(200);
    expect(notices.body.notices).toMatchObject([
      { kind: 'seguridad.soporte', ref: opened.body.id },
    ]);

    // La copia de datos lleva sus casos con la conversación, y sus denuncias (vacías aquí).
    const copy = await http()
      .post('/v1/privacy/export')
      .set(marta.auth)
      .send({ sections: ['account'] })
      .expect(200);
    expect(copy.body.sections.account.support).toMatchObject([
      { case: { ref: 'S-1' }, messages: [{ from: 'persona' }, { from: 'equipo' }] },
    ]);
    expect(copy.body.sections.account.moderation).toEqual({
      reports: [],
      decisions: [],
      appeals: [],
    });

    const latest = await http().get(`/v1/admin/support/cases/${opened.body.id}`).set(auth);
    await http()
      .post(`/v1/admin/support/cases/${opened.body.id}/resolve`)
      .set(auth)
      .send({ seenAt: latest.body.case.updatedAt })
      .expect(204);
    const resolved = await http().get('/v1/admin/support/cases/resolved').set(auth).expect(200);
    expect(resolved.body).toMatchObject([{ id: opened.body.id, status: 'resuelto' }]);
    await http().post(`/v1/admin/support/cases/${opened.body.id}/reopen`).set(auth).expect(204);

    const audit = await http().get('/v1/admin/platform/audit').set(bossAuth).expect(200);
    expect(audit.body.entries.map((e: { action: string }) => e.action)).toContain(
      'Caso de soporte',
    );
  });

  test('cada ruta que da trabajo al equipo tiene su tope por hora', async () => {
    await start('', { moderation: true, support: true });
    const { auth } = await user('martasoler');
    const id = '00000000-0000-7000-8000-000000000000';
    // Cuentan también las que no son válidas. Sin sesión, un token inventado no da más intentos.
    const limits: [path: string, limit: number, headers: (i: number) => Record<string, string>][] =
      [
        ['reports', 30, () => auth],
        [`moderation/${id}/appeals`, 10, () => auth],
        ['support/cases', 10, () => auth],
        [`support/cases/${id}/messages`, 60, () => auth],
        ['illegal-content', 10, (i) => ({ Authorization: `Bearer inventado-0123456789-${i}` })],
        ['admin/session', 30, (i) => ({ Authorization: `Bearer inventado-0123456789-${i}` })],
        [
          'admin/enroll/options',
          30,
          (i) => ({ Authorization: `Bearer inventado-0123456789-${i}` }),
        ],
      ];
    for (const [path, limit, headers] of limits) {
      const send = async (i: number) =>
        (await http().post(`/v1/${path}`).set(headers(i)).send({})).status;
      for (let i = 0; i < limit; i++) expect([path, await send(i)]).toEqual([path, 400]);
      expect([path, await send(limit)]).toEqual([path, 429]);
    }
  });

  test('soporte ve el plan de Citas y levanta una retirada heredada, con registro (INT-05, INT-06)', async () => {
    await start('', { moderation: true, support: true });
    const marta = await user('martasoler');
    await verify(marta.auth);
    const { body: item } = await http()
      .post('/v1/support/cases')
      .set(marta.auth)
      .send({ topic: 'citas', subject: 'No puedo entrar', text: 'Este número es nuevo.' })
      .expect(201);
    const auth = await staffAuth('soporte');
    const url = `/v1/admin/support/cases/${item.id}`;
    const dating = async () => (await http().get(url).set(auth).expect(200)).body.dating;
    expect(await dating()).toEqual({ plan: null, inheritedUntil: null });
    // Sin retirada heredada no hay nada que levantar.
    await http().post(`${url}/dating-removal/lift`).set(auth).expect(409);
    const until = new Date(Date.now() + 86_400_000);
    await inheritRemoval(marta.accountId, until);
    expect(await dating()).toEqual({ plan: null, inheritedUntil: until.toISOString() });
    await http()
      .post(`${url}/dating-removal/lift`)
      .set(await staffAuth())
      .expect(403);
    await http().post(`${url}/dating-removal/lift`).set(auth).expect(204);
    expect(await dating()).toEqual({ plan: null, inheritedUntil: null });

    // Con la base de Citas caída el caso se abre igual, y se dice (AVI-06).
    const broken = jest.spyOn(service<Citas>(CITAS).profiles, 'forStaff');
    broken.mockRejectedValueOnce(new Error('sin base'));
    const { body } = await http().get(url).set(auth).expect(200);
    expect(body).toMatchObject({ dating: null, datingFailed: true });
  });
});
