import { createDatingProfile, profileIdOf } from '@lumen/citas/testing';
import { randomUUID } from 'node:crypto';
import { enrollMember, VirtualSecurityKey } from '@lumen/staff/testing';
import type { Comida } from '@lumen/comida';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import { COMIDA } from '../comida/tokens';
import { IDENTITY } from '../identity/tokens';
import { MODERATION } from '../moderation/tokens';
import { citasAppHarness } from '../testing/citas-app';
import { PIXEL } from '../testing/e2e';
import { JOB_PROFILE } from '../testing/trabajo';

const REMOVAL = {
  action: 'retirar',
  ground: 'condiciones',
  statement: 'La oferta pide dinero por adelantado, algo que prohíben las condiciones.',
  seen: 0,
};

describe('moderación y panel interno (TRV-07, TRV-11, TRV-22, CUM-02, SEC-21)', () => {
  const { start, http, user, verify, verifier, citas, staff, staffAuth, service, sent } =
    citasAppHarness();

  /** Dos personas en Citas; Marta denuncia a Laia por perfil falso. */
  async function reportedCase() {
    await start('', { moderation: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    await verify(marta.auth);
    await verify(laia.auth);
    await createDatingProfile(citas(), marta.accountId);
    await createDatingProfile(citas(), laia.accountId);
    await http()
      .post('/v1/citas/reports')
      .set(marta.auth)
      .send({
        targetId: await profileIdOf(citas(), laia.accountId),
        reason: 'perfil-falso',
        details: 'Usa las fotos de una amiga mía',
        messages: [],
      })
      .expect(201);
    return { marta, laia };
  }

  /** Seguridad arranca e invita por la API a una moderadora, que entra con su llave. */
  async function team() {
    const boss = await enrollMember(staff(), await staff().keys.bootstrapInvite('Rosa F.'));
    const bossAuth = { Authorization: `Bearer ${boss.token}` };
    const { invite } = (
      await http()
        .post('/v1/admin/invites')
        .set(bossAuth)
        .send({ name: 'Núria V.', role: 'moderacion' })
        .expect(201)
    ).body;
    const key = new VirtualSecurityKey();
    const enroll = (await http().post('/v1/admin/enroll/options').send({ invite }).expect(200))
      .body;
    await http()
      .post('/v1/admin/enroll')
      .send({
        invite,
        challengeId: enroll.challengeId,
        response: await key.register(enroll.options),
      })
      .expect(204);
    const login = (await http().post('/v1/admin/session/options').expect(200)).body;
    const session = await http()
      .post('/v1/admin/session')
      .send({ challengeId: login.challengeId, response: await key.sign(login.options) })
      .expect(201);
    expect(session.body.session.member).toMatchObject({ name: 'Núria V.', role: 'moderacion' });
    return { bossAuth, modAuth: { Authorization: `Bearer ${session.body.token}` } };
  }

  test('seguridad ve el personal y da de baja a un miembro, que pierde la sesión (SEG-52)', async () => {
    await start('', { moderation: true });
    const { modAuth, bossAuth } = await team();
    await http().get('/v1/admin/staff').set(modAuth).expect(403);
    const before = await http().get('/v1/admin/staff').set(bossAuth).expect(200);
    expect(before.body.members).toMatchObject([
      { name: 'Rosa F.', role: 'seguridad', active: true },
      { name: 'Núria V.', role: 'moderacion', active: true },
    ]);
    expect(before.body.invites).toEqual([]);
    const [rosa, nuria] = before.body.members;
    await http().post(`/v1/admin/staff/${nuria.id}/disable`).set(modAuth).expect(403);
    await http().post(`/v1/admin/staff/${rosa.id}/disable`).set(bossAuth).expect(403);
    await http().post(`/v1/admin/staff/${nuria.id}/disable`).set(bossAuth).expect(204);
    await http().get('/v1/admin/session').set(modAuth).expect(401);
    // Una invitación propia no se aprueba a sí misma.
    const created = await http()
      .post('/v1/admin/invites')
      .set(bossAuth)
      .send({ name: 'Marc T.', role: 'seguridad' })
      .expect(201);
    expect(created.body).toMatchObject({ needsApproval: false });
    await http().post(`/v1/admin/invites/${created.body.id}/approve`).set(bossAuth).expect(403);
    await http().delete('/v1/admin/session').set(bossAuth).expect(204);
    await http().get('/v1/admin/session').set(bossAuth).expect(401);
  });

  /** Una oferta de prueba y quien la mira, con la edad comprobada. */
  async function openJob() {
    await start('', { moderation: true, trabajo: true });
    const people = [await user('martasoler'), await user('laiagiro'), await user('polserra')];
    for (const { auth } of people) await verify(auth);
    const { jobs } = (await http().get('/v1/trabajo/jobs').set(people[0]!.auth).expect(200)).body;
    const url = `/v1/trabajo/jobs/${jobs[0].id}`;
    return { people, url, jobId: jobs[0].id as string, marta: people[0]! };
  }

  test('las denuncias de una oferta llegan a la cola y «sin infracción» la devuelve (USO-04)', async () => {
    const { people, url, marta } = await openJob();
    for (const { auth } of people)
      await http().post(`${url}/reports`).set(auth).send({ reason: 'pide-dinero' }).expect(204);
    await http().get(url).set(marta.auth).expect(404);
    const { modAuth } = await team();
    const queue = await http().get('/v1/admin/moderation/cases').set(modAuth).expect(200);
    expect(queue.body.cases).toMatchObject([
      { origin: 'trabajo', target: 'oferta', reason: 'fraude', reports: 3 },
    ]);
    await http()
      .post(`/v1/admin/moderation/cases/${queue.body.cases[0].id}/decision`)
      .set(modAuth)
      .send({ ...REMOVAL, action: 'sin-infraccion' })
      .expect(409);
    // Llegaron tres: primero hay que leer las dos últimas (CAR-01).
    const { revision: seen } = (
      await http()
        .get(`/v1/admin/moderation/cases/${queue.body.cases[0].id}`)
        .set(modAuth)
        .expect(200)
    ).body;
    await http()
      .post(`/v1/admin/moderation/cases/${queue.body.cases[0].id}/decision`)
      .set(modAuth)
      .send({ ...REMOVAL, action: 'sin-infraccion', seen })
      .expect(204);
    await http().get(url).set(marta.auth).expect(200);
    const mine = await http().get('/v1/moderation').set(marta.auth).expect(200);
    expect(mine.body.reports).toMatchObject([
      { target: 'oferta', decision: { action: 'sin-infraccion' } },
    ]);
  });

  test('una oferta que excluye y una empresa denunciada llegan a la cola con su motivo (D-242)', async () => {
    const { people } = await openJob();
    const [marta, laia] = [people[0]!, people[1]!];
    await http().put('/v1/trabajo/profile').set(laia.auth).send(JOB_PROFILE).expect(200);
    const { body: company } = await http()
      .post('/v1/trabajo/employer/companies')
      .set(laia.auth)
      .send({ name: 'Taverna Laia', sector: 'hosteleria', city: 'Lleida', description: 'Tapas.' })
      .expect(201);
    await http()
      .post(`/v1/trabajo/employer/companies/${company.id}/jobs`)
      .set(laia.auth)
      .send({
        title: 'Sala',
        description: 'Chica joven para servir mesas.',
        category: 'hosteleria',
        province: 'lleida',
        schedule: 'completa',
        contract: 'indefinido',
        salary: { minCents: 1_900_000, maxCents: 1_900_000, period: 'anual', agreement: 'Sala' },
        skills: [],
        questions: [],
      })
      .expect(201);
    await http()
      .post(`/v1/trabajo/companies/${company.id}/reports`)
      .set(marta.auth)
      .send({ reason: 'falsa' })
      .expect(204);
    const { modAuth } = await team();
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(modAuth).expect(200))
      .body;
    expect(cases).toHaveLength(2);
    expect(cases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'oferta', reason: 'discriminacion' }),
        expect.objectContaining({ target: 'cuenta', origin: 'trabajo' }),
      ]),
    );
  });

  test('un aviso sin cuenta: se busca el contenido, se retira y se contesta por correo (USO-06)', async () => {
    const { url, jobId, marta } = await openJob();
    const { id } = (
      await http()
        .post('/v1/illegal-content')
        .send({
          url: 'https://lumen.app/trabajo',
          explanation: 'Una oferta pide dinero por adelantado para el uniforme.',
          childAbuse: false,
          name: 'Rosa Ferrer',
          email: 'rosa@example.com',
          goodFaith: true,
          language: 'ca',
        })
        .expect(201)
    ).body;
    const { modAuth } = await team();
    const path = `/v1/admin/moderation/cases/${id}`;
    await http().post(`${path}/decision`).set(modAuth).send(REMOVAL).expect(400);
    const link = (to: string) => http().post(`${path}/content`).set(modAuth).send({ url: to });
    await link('https://lumen.app/trabajo').expect(404);
    await link(`https://lumen.app/trabajo/oferta/${jobId}`).expect(200, { id });
    await http().post(`${path}/decision`).set(modAuth).send(REMOVAL).expect(204);
    await http().get(url).set(marta.auth).expect(404);
    const letters = sent().filter(({ address }) => address === 'rosa@example.com');
    expect(letters.map(({ template }) => template)).toEqual(['notice_received', 'notice_upheld']);
  });

  test('una cuenta denunciada llega con su perfil, y la foto solo la abre el equipo desde su caso', async () => {
    await start('', { moderation: true, social: true, messaging: true });
    const [marta, laia] = [await user('martasoler'), await user('laiagiro')];
    const photo = await http()
      .put('/v1/social/media')
      .set(laia.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(PIXEL)
      .expect(200);
    const mediaId = photo.body.id as string;
    await http().put('/v1/social/profile/photo').set(laia.auth).send({ mediaId }).expect(200);
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: laia.accountId, reason: 'suplantacion', block: false })
      .expect(201);
    const { modAuth } = await team();
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(modAuth).expect(200))
      .body;
    const path = `/v1/admin/moderation/cases/${cases[0].id}`;
    const { evidence } = (await http().get(path).set(modAuth).expect(200)).body;
    expect(evidence).toMatchObject({ mediaIds: [mediaId] });
    expect(evidence.text).toContain('@laiagiro');
    const opened = await http().get(`${path}/media/${mediaId}`).set(modAuth).expect(200);
    expect(opened.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'cache-control': 'private, no-store',
    });
    // Ni otra foto que no sea de las pruebas, ni sin ser del equipo.
    const other = await http()
      .put('/v1/social/media')
      .set(laia.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(PIXEL)
      .expect(200);
    await http().get(`${path}/media/${other.body.id}`).set(modAuth).expect(404);
    await http().get(`${path}/media/${mediaId}`).set(marta.auth).expect(401);
  });

  test('la denuncia llega a la cola; decidir retira el perfil y la persona puede reclamar', async () => {
    const { laia, marta } = await reportedCase();
    const { modAuth, bossAuth } = await team();

    await http().get('/v1/admin/moderation/cases').set(marta.auth).expect(401);
    const queue = await http().get('/v1/admin/moderation/cases').set(modAuth).expect(200);
    expect(queue.body).toMatchObject({
      total: 1,
      cases: [{ origin: 'citas', target: 'perfil', reason: 'suplantacion', reports: 1 }],
    });
    const caseId = queue.body.cases[0].id as string;
    const detail = await http()
      .get(`/v1/admin/moderation/cases/${caseId}`)
      .set(modAuth)
      .expect(200);
    expect(detail.body.evidence.told).toEqual(['Usa las fotos de una amiga mía']);
    expect(JSON.stringify(detail.body)).not.toContain(marta.accountId);

    const remove = (seen: number) =>
      http().post(`/v1/admin/moderation/cases/${caseId}/decision`).set(modAuth).send({
        action: 'retirar',
        ground: 'condiciones',
        statement: 'El perfil usa fotos de otra persona, algo que prohíben las condiciones.',
        seen,
      });
    const reopen = (auth: typeof modAuth) =>
      http().post(`/v1/admin/moderation/cases/${caseId}/reopen`).set(auth);
    await remove(0).expect(204);
    // Decidido por error: vuelve a la cola y se decide otra vez. Solo quien modera puede.
    await reopen(bossAuth).expect(403);
    expect((await reopen(modAuth).expect(200)).body).toEqual({ id: caseId });
    const again = await http().get('/v1/admin/moderation/cases').set(modAuth).expect(200);
    expect(again.body.total).toBe(1);
    // Con lo que se leyó antes de reabrirlo no se decide (REP9-01).
    await remove(0).expect(409);
    const reread = await http()
      .get(`/v1/admin/moderation/cases/${caseId}`)
      .set(modAuth)
      .expect(200);
    await remove(reread.body.revision).expect(204);
    const laiaProfile = await profileIdOf(citas(), laia.accountId);
    await http().get(`/v1/citas/profiles/${laiaProfile}`).set(marta.auth).expect(404);

    const mine = await http().get('/v1/moderation').set(laia.auth).expect(200);
    expect(mine.body.decisions[0]).toMatchObject({
      caseId,
      decision: { action: 'retirar', automatedDetection: false },
    });
    await http()
      .post(`/v1/moderation/${caseId}/appeals`)
      .set(laia.auth)
      .send({ text: 'Las fotos son mías, puedo enseñar mi documento.' })
      .expect(201);
    const reporter = await http().get('/v1/moderation').set(marta.auth).expect(200);
    expect(reporter.body.reports[0].decision.action).toBe('retirar');

    // La reclamación da motivo para volver a abrir un caso ya decidido.
    const appeals = await http().get('/v1/admin/moderation/appeals').set(modAuth).expect(200);
    expect(appeals.body).toMatchObject([{ case: { id: caseId, status: 'resuelto' } }]);
    const decided = await http()
      .get(`/v1/admin/moderation/cases/${caseId}`)
      .set(modAuth)
      .expect(200);
    expect(decided.body.deciders).toMatchObject([{ name: 'Núria V.' }]);

    // Con la reclamación pendiente no se reabre: se resuelve, y lo hace otra persona.
    await reopen(modAuth).expect(409);

    await http().get('/v1/admin/platform/audit').set(modAuth).expect(403);
    const audit = await http().get('/v1/admin/platform/audit').set(bossAuth).expect(200);
    expect(audit.body.intact).toBe(true);
    expect(audit.body.entries.map((e: { action: string }) => e.action)).toEqual(
      expect.arrayContaining([
        'Caso de moderación',
        'Decisión: retirar el contenido',
        'Acceso a un caso',
      ]),
    );
  });

  test('a una cuenta ya restringida se la puede denunciar otra vez; a una cerrada, no (MED-08)', async () => {
    const { marta, laia } = await reportedCase();
    const measures = service<Identity>(IDENTITY).staff;
    const report = () =>
      http()
        .post('/v1/reports')
        .set(marta.auth)
        .send({ accountId: laia.accountId, reason: 'acoso', block: false });
    await measures.restrict(laia.accountId);
    await http().get(`/v1/profiles/${laia.accountId}`).set(marta.auth).expect(404);
    await report().expect(201);
    expect(await measures.idByUsername('laiagiro')).toBe(laia.accountId);
    await measures.close(laia.accountId);
    await report().expect(404);
  });

  test('un pilar se pone en pausa y se reanuda sin desplegar (TRV-18, D-184)', async () => {
    const { marta } = await reportedCase();
    const { modAuth, bossAuth } = await team();
    const likes = () => http().get('/v1/citas/discover').set(marta.auth);
    const before = (await likes()).status;
    expect(before).not.toBe(404);
    const act = (what: string, auth: typeof modAuth) =>
      http().post(`/v1/admin/platform/pillars/${what}`).set(auth);
    const reason = 'Las fotos no cargan.';
    await act('citas/pause', modAuth).send({ reason }).expect(403);
    // Empresas no tiene rutas propias: se para el pilar en el que está.
    for (const wrong of ['banca', 'empresas'])
      await act(`${wrong}/pause`, bossAuth).send({ reason }).expect(400);
    await act('citas/pause', bossAuth).send({ reason }).expect(204);
    await act('citas/pause', bossAuth).send({ reason }).expect(409);
    await likes().expect(404);
    const list = await http().get('/v1/admin/platform/pillars').set(modAuth).expect(200);
    expect(list.body.find((p: { pillar: string }) => p.pillar === 'citas')).toMatchObject({
      compiled: true,
      paused: { by: 'Rosa F.', reason },
    });
    await act('citas/resume', bossAuth).expect(204);
    await likes().expect(before);
  });

  test('fuera de moderación solo se sabe si hay una medida activa (D-273)', async () => {
    await start('', { moderation: true, support: true });
    const [marta, laia] = [await user('martasoler'), await user('laiagiro')];
    const report = { accountId: laia.accountId, reason: 'acoso', block: false };
    await http().post('/v1/reports').set(marta.auth).send(report).expect(201);
    const ask = await http().post('/v1/support/cases').set(laia.auth).send(ASK).expect(201);
    const [mod, agent] = [await staffAuth('moderacion'), await staffAuth('soporte')];
    const found = async (auth: Record<string, string>) =>
      (await http().get('/v1/admin/people/accounts?q=laia').set(auth).expect(200)).body[0];
    expect(await found(mod)).toMatchObject({ reports: 1, measured: false });
    expect(await found(agent)).toMatchObject({ reports: null, measured: false });
    const [item] = (await http().get('/v1/admin/moderation/cases').set(mod)).body.cases;
    const path = `/v1/admin/moderation/cases/${item.id}`;
    await http().get(path).set(mod).expect(200);
    await http()
      .post(`${path}/decision`)
      .set(mod)
      .send({ ...REMOVAL, action: 'avisar' })
      .expect(204);
    await http().get(`/v1/admin/support/cases/${ask.body.id}`).set(agent).expect(200);
    const file = await http()
      .get(`/v1/admin/people/accounts/${laia.accountId}`)
      .set(agent)
      .expect(200);
    expect(file.body).toMatchObject({
      account: { reports: null, measured: true },
      events: [],
      openCases: [],
    });
  });

  test('la ficha exige acceso; el contacto, la aprobación de seguridad', async () => {
    const { laia } = await reportedCase();
    const { modAuth, bossAuth } = await team();
    const people = await http()
      .get('/v1/admin/people/accounts?q=laia&filter=todos')
      .set(modAuth)
      .expect(200);
    expect(people.body).toMatchObject([{ username: 'laiagiro', reports: 1, status: 'activa' }]);
    expect(people.body[0]).not.toHaveProperty('phone');
    await http().get(`/v1/admin/people/accounts/${laia.accountId}`).set(modAuth).expect(403);

    const [item] = (await http().get('/v1/admin/moderation/cases').set(modAuth)).body.cases;
    const justification = 'Comprobar si la denunciada usa fotos de otra persona.';
    await http()
      .post('/v1/admin/people/access')
      .set(modAuth)
      .send({ accountId: laia.accountId, scope: 'caso', caseRef: 'M-999', justification })
      .expect(403);
    await http()
      .post('/v1/admin/people/access')
      .set(modAuth)
      .send({ accountId: laia.accountId, scope: 'caso', caseRef: item.ref, justification })
      .expect(201);
    const ficha = await http()
      .get(`/v1/admin/people/accounts/${laia.accountId}`)
      .set(modAuth)
      .expect(200);
    expect(ficha.body).toMatchObject({ contact: null, account: { username: 'laiagiro' } });

    const asked = await http()
      .post('/v1/admin/people/access')
      .set(modAuth)
      .send({ accountId: laia.accountId, scope: 'contacto', caseRef: item.ref, justification })
      .expect(201);
    const pendingFor = async (auth: Record<string, string>) =>
      (await http().get('/v1/admin/people/access').set(auth).expect(200)).body.pending;
    expect(await pendingFor(modAuth)).toEqual([]);
    expect(await pendingFor(bossAuth)).toMatchObject([{ id: asked.body.id, status: 'pendiente' }]);
    await http()
      .post(`/v1/admin/people/access/${asked.body.id}`)
      .set(modAuth)
      .send({ approve: true })
      .expect(403);
    await http()
      .post(`/v1/admin/people/access/${asked.body.id}`)
      .set(bossAuth)
      .send({ approve: true })
      .expect(201);
    const withContact = await http()
      .get(`/v1/admin/people/accounts/${laia.accountId}`)
      .set(modAuth)
      .expect(200);
    expect(withContact.body.contact.phone).toMatch(/^\+34/);
    // Verla en una búsqueda también cuenta: en una fuga hay que saber a quién avisar (SIM-06).
    const { entries } = (
      await http()
        .get(`/v1/admin/platform/audit?days=1&text=${laia.accountId}`)
        .set(bossAuth)
        .expect(200)
    ).body;
    expect(entries.map((entry: { action: string }) => entry.action)).toContain(
      'Búsqueda de usuarios',
    );
  });

  test('soporte cierra las sesiones de una cuenta robada, con un caso que lo justifica (MED-11)', async () => {
    await start('', { moderation: true, support: true });
    const ana = await user('anaprats');
    const { id } = (await http().post('/v1/support/cases').set(ana.auth).send(ASK).expect(201))
      .body;
    const [support, boss] = [await staffAuth('soporte'), await staffAuth()];
    const close = () =>
      http().post(`/v1/admin/people/accounts/${ana.accountId}/sessions/close`).set(support);
    await close().expect(403);
    await http().get('/v1/account').set(ana.auth).expect(200);
    await http().get(`/v1/admin/support/cases/${id}`).set(support).expect(200);
    await close().expect(204);
    await http().get('/v1/account').set(ana.auth).expect(401);
    const { entries } = (
      await http()
        .get(`/v1/admin/platform/audit?days=1&text=${ana.accountId}`)
        .set(boss)
        .expect(200)
    ).body;
    expect(entries[0]).toMatchObject({ action: 'Sesiones cerradas', caseRef: 'S-1' });
  });

  test('soporte deja repetir la verificación a quien salió menor por error, con su caso', async () => {
    await start('', { moderation: true, support: true });
    const ana = await user('anaprats');
    verifier().outcome = 'underage';
    await verify(ana.auth);
    const { id } = (await http().post('/v1/support/cases').set(ana.auth).send(ASK).expect(201))
      .body;
    const support = await staffAuth('soporte');
    const moderation = service<Moderation>(MODERATION);
    const identity = service<Identity>(IDENTITY);
    await moderation.intake.minors(await identity.staff.underage());
    const [opened] = (await moderation.cases.queue()).cases;
    const mod = await staffAuth('moderacion');
    const seen = async () =>
      (await http().get(`/v1/admin/moderation/cases/${opened!.id}`).set(mod).expect(200)).body;
    expect(await seen()).toMatchObject({ verification: 'underage', revision: 0 });
    const reset = () =>
      http().post(`/v1/admin/people/accounts/${ana.accountId}/verification/reset`).set(support);
    await reset().expect(403);
    await http().get(`/v1/admin/support/cases/${id}`).set(support).expect(200);
    await reset().expect(204);
    await reset().expect(409);
    // Quien lo tuviera delante lo tiene que volver a leer.
    expect(await seen()).toMatchObject({ verification: 'none', revision: 1 });
    const { body } = await http().get('/v1/account').set(ana.auth).expect(200);
    expect(body.verification).toBe('none');
    expect(sent().at(-1)).toMatchObject({ template: 'verification_again' });

    // Cerrada por error y vuelta a abrir: sin sesión, solo se entera si se le escribe (REG10-02).
    const path = `/v1/admin/moderation/cases/${opened!.id}`;
    const decide = async (action: string) =>
      http()
        .post(`${path}/decision`)
        .set(mod)
        .send({ ...REMOVAL, action, seen: (await seen()).revision })
        .expect(204);
    await decide('cerrar');
    expect(sent().at(-1)).toMatchObject({ template: 'account_closed' });
    await http().post(`${path}/reopen`).set(mod).expect(200);
    await decide('sin-infraccion');
    expect(sent().at(-1)).toMatchObject({ template: 'account_reopened' });
  });

  const JUSTIFICATION = 'Comprobar lo que cuenta la denuncia.';
  const ASK = { subject: 'No me llega el código', text: 'Ayuda.', topic: 'nucleo' };
  const report = (auth: Record<string, string>, accountId: string) =>
    http().post('/v1/reports').set(auth).send({ accountId, reason: 'acoso', block: false });

  test('nadie toca nada de su propia cuenta, en ninguna cola, y cada intento queda anotado (PER-14)', async () => {
    await start('', { moderation: true, support: true, comida: true });
    const [ana, marta] = [await user('anaprats'), await user('martasoler')];
    verifier().outcome = 'needs_review';
    await verify(ana.auth);
    await report(marta.auth, ana.accountId).expect(201);
    const help = (await http().post('/v1/support/cases').set(ana.auth).send(ASK).expect(201)).body
      .id;
    const [boss, ops, mod] = [
      await staffAuth(),
      await staffAuth('operaciones'),
      await staffAuth('moderacion'),
    ];
    const { members } = (await http().get('/v1/admin/staff').set(boss).expect(200)).body;
    // Ana es de Operaciones; aquí también la de Seguridad, para probar sus rutas.
    for (const { id } of members.slice(0, 2))
      await http()
        .post(`/v1/admin/staff/${id}/account`)
        .set(boss)
        .send({ username: 'anaprats' })
        .expect(204);
    const [item] = (await http().get('/v1/admin/moderation/cases').set(mod)).body.cases;
    const access = { accountId: ana.accountId, caseRef: item.ref, justification: JUSTIFICATION };
    const contact = await http()
      .post('/v1/admin/people/access')
      .set(mod)
      .send({ ...access, scope: 'contacto' })
      .expect(201);
    const [review] = await service<Identity>(IDENTITY).staff.kycQueue();
    // La suya no le sale en la cola: no la podría abrir.
    expect((await http().get('/v1/admin/people/kyc').set(ops).expect(200)).body).toEqual([]);
    // Un pedido suyo y otro hecho en su restaurante.
    const [order, hers] = [randomUUID(), randomUUID()];
    jest.spyOn(service<Comida>(COMIDA).claims, 'list').mockResolvedValue([
      { orderId: order, customerId: ana.accountId, venueOwnerId: randomUUID() },
      { orderId: hers, customerId: randomUUID(), venueOwnerId: ana.accountId },
    ] as never);

    const attempts: [typeof boss, 'get' | 'post', string, object?][] = [
      [ops, 'get', `people/accounts/${ana.accountId}`],
      [ops, 'post', 'people/access', { ...access, scope: 'caso' }],
      [boss, 'post', `people/access/${contact.body.id}`, { approve: true }],
      [ops, 'post', `people/kyc/${review!.sessionId}`, { outcome: 'aprobar' }],
      [ops, 'get', `support/cases/${help}`],
      [ops, 'post', `support/cases/${help}/reopen`],
      [ops, 'post', `support/order-claims/${order}`, { refund: true }],
      [ops, 'post', `support/order-claims/${hers}`, { refund: true }],
    ];
    for (const [auth, method, path, body] of attempts) {
      const res = await http()[method](`/v1/admin/${path}`).set(auth).send(body);
      expect([path, res.status, res.body.error?.code]).toEqual([path, 403, 'OWN_ACCOUNT']);
    }
    const claims = await http().get('/v1/admin/support/order-claims').set(ops).expect(200);
    expect(claims.body).toEqual([]);
    const queue = await http().get('/v1/admin/support/cases').set(ops).expect(200);
    expect(queue.body).toEqual({ cases: [], total: 0 });
    await http()
      .post(`/v1/admin/moderation/cases/${item.id}/decision`)
      .set(mod)
      .send({ ...REMOVAL, action: 'avisar' })
      .expect(204);
    // En los decididos se ve qué se decidió y quién (JOR-08).
    const decided = await http().get('/v1/admin/moderation/cases/resolved').set(mod).expect(200);
    expect(decided.body).toMatchObject([
      { id: item.id, action: 'avisar', by: [expect.any(String)] },
    ]);
    await http()
      .post(`/v1/moderation/${item.id}/appeals`)
      .set(ana.auth)
      .send({ text: 'No he acosado a nadie.' })
      .expect(201);
    const appeals = await http().get('/v1/admin/moderation/appeals').set(ops).expect(200);
    // La suya no le sale: la resuelve otra persona.
    expect(appeals.body).toEqual([]);
    const denied = await http()
      .get('/v1/admin/platform/audit')
      .query({ text: 'le afecta a sí mismo' })
      .set(boss)
      .expect(200);
    expect(denied.body.entries).toHaveLength(attempts.length);
  });

  test('un caso ya cerrado o de otra cola no abre la ficha, y borrar la cuenta lo quita todo (SEC-21, SEC-32)', async () => {
    await start('', { moderation: true, support: true });
    const [marta, laia] = [await user('martasoler'), await user('laiagiro')];
    await report(marta.auth, laia.accountId).expect(201);
    const open = async () =>
      (await http().post('/v1/support/cases').set(laia.auth).send(ASK).expect(201)).body;
    const help = await open();
    const [mod, agent] = [await staffAuth('moderacion'), await staffAuth('soporte')];
    const [item] = (await http().get('/v1/admin/moderation/cases').set(mod)).body.cases;
    // Un caso de moderación no justifica el acceso de quien solo lleva soporte.
    const access = { accountId: laia.accountId, scope: 'caso', justification: JUSTIFICATION };
    const ask = (caseRef: string) =>
      http()
        .post('/v1/admin/people/access')
        .set(agent)
        .send({ ...access, caseRef });
    await ask(item.ref).expect(403);
    await ask(help.ref).expect(201);

    const seenAt = help.updatedAt;
    await http()
      .post(`/v1/admin/support/cases/${help.id}/resolve`)
      .set(agent)
      .send({ seenAt })
      .expect(204);
    await http()
      .post(`/v1/admin/moderation/cases/${item.id}/decision`)
      .set(mod)
      .send({ ...REMOVAL, action: 'avisar' })
      .expect(204);
    const [otherMod, otherAgent] = [await staffAuth('moderacion'), await staffAuth('soporte')];
    await http().get(`/v1/admin/moderation/cases/${item.id}`).set(otherMod).expect(403);
    await http().get(`/v1/admin/support/cases/${help.id}`).set(otherAgent).expect(403);

    await open();
    await report(marta.auth, laia.accountId).expect(201);
    await http().delete('/v1/account').set(laia.auth).send({ confirm: true }).expect(204);
    const get = async (path: string, auth: typeof mod) =>
      (await http().get(`/v1/admin/${path}`).set(auth).expect(200)).body;
    expect(await get('support/cases', agent)).toMatchObject({ total: 0 });
    expect(await get('moderation/cases', mod)).toMatchObject({ total: 0 });
    expect(await get('people/access', agent)).toEqual({ pending: [], mine: [] });
  });

  test('un acceso de un caso no vale para otro de la misma persona, y el registro dice cuál', async () => {
    const { marta, laia } = await reportedCase();
    const { modAuth, bossAuth } = await team();
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: laia.accountId, reason: 'acoso', block: false })
      .expect(201);
    const { cases } = (await http().get('/v1/admin/moderation/cases').set(modAuth)).body;
    expect(cases).toHaveLength(2);
    for (const { id } of cases)
      await http().get(`/v1/admin/moderation/cases/${id}`).set(modAuth).expect(200);
    const found = await http()
      .get('/v1/admin/platform/audit')
      .query({ text: 'caso de moderación' })
      .set(bossAuth)
      .expect(200);
    expect(found.body.entries.map((e: { caseRef: string }) => e.caseRef).sort()).toEqual(
      cases.map((c: { ref: string }) => c.ref).sort(),
    );
  });

  test('denunciar una cuenta y bloquearla, y avisos de contenido ilegal sin cuenta', async () => {
    const { marta, laia } = await reportedCase();
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: laia.accountId, reason: 'acoso', block: true })
      .expect(201);
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: randomUUID(), reason: 'acoso', block: false })
      .expect(404);
    const blocks = await http().get('/v1/blocks').set(marta.auth).expect(200);
    expect(blocks.body.blocked).toHaveLength(1);
    await http()
      .post('/v1/reports')
      .set(marta.auth)
      .send({ accountId: marta.accountId, reason: 'acoso', block: false })
      .expect(400);
    await http()
      .post('/v1/illegal-content')
      .send({
        url: 'https://lumen.example/social/p/1',
        explanation: 'Vende entradas falsas para un concierto que no existe.',
        childAbuse: false,
        name: 'Rosa Ferrer',
        email: 'rosa@example.com',
        goodFaith: true,
      })
      .expect(201);
    const { modAuth } = await team();
    const summary = await http().get('/v1/admin/platform/summary').set(modAuth).expect(200);
    expect(summary.body).toContainEqual(
      expect.objectContaining({ queue: 'moderation', pending: 3, available: true }),
    );
  });
});
