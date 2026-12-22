import { citasAppHarness } from '../testing/citas-app';

const PROFILE = {
  name: 'Marta Soler',
  headline: 'Camarera con cinco años de sala',
  about: '',
  province: 'lleida',
  experience: [],
  education: [],
  skills: ['sala'],
  languages: [],
  availability: 'inmediata',
  openToWork: true,
};
const OFFER = {
  title: 'Ayudante de cocina',
  description: 'Preparación de mise en place y limpieza de partida.',
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'temporal',
  salary: {
    minCents: 1_800_000,
    maxCents: 1_950_000,
    period: 'anual',
    agreement: 'Convenio de hostelería de Cataluña',
  },
  skills: ['cocina'],
  questions: [],
};

describe('rutas de Trabajo (TRA-01, 05, 10, 12, 16, 33, 36; EMP-01, 08)', () => {
  const { start, http, user, verify } = citasAppHarness();

  const verified = async (username: string) => {
    const person = await user(username);
    await verify(person.auth);
    return person;
  };

  test('sin sesión no hay nada, y con el pilar apagado las rutas no existen', async () => {
    await start('', { trabajo: true });
    await http().get('/v1/trabajo/jobs').expect(401);
    const me = await user('martasoler');
    await http().get('/v1/trabajo/jobs').set(me.auth).expect(200);
  });

  test('en la versión pública (Social y Citas) Trabajo responde 404', async () => {
    await start('social,citas', { trabajo: true });
    const me = await user('martasoler');
    await http().get('/v1/trabajo/jobs').set(me.auth).expect(404);
    await http().get('/v1/trabajo/employer/companies').set(me.auth).expect(404);
  });

  test('el perfil exige identidad verificada y rechaza campos desconocidos', async () => {
    await start('', { trabajo: true });
    const me = await user('martasoler');
    await http().put('/v1/trabajo/profile').set(me.auth).send(PROFILE).expect(403);
    await verify(me.auth);
    await http()
      .put('/v1/trabajo/profile')
      .set(me.auth)
      .send({ ...PROFILE, datingBio: 'no' })
      .expect(400);
    await http().put('/v1/trabajo/profile').set(me.auth).send(PROFILE).expect(200);
    const state = await http().get('/v1/trabajo/profile').set(me.auth).expect(200);
    expect(state.body.profile).toMatchObject({ name: 'Marta Soler', openToWork: true });
  });

  test('buscar, inscribirse una vez y seguir el estado; la empresa publica y selecciona', async () => {
    await start('', { trabajo: true });
    const marta = await verified('martasoler');
    const laia = await verified('laiagiro');
    await http().put('/v1/trabajo/profile').set(marta.auth).send(PROFILE).expect(200);
    await http()
      .put('/v1/trabajo/profile')
      .set(laia.auth)
      .send({ ...PROFILE, name: 'Laia Giró' })
      .expect(200);

    const company = await http()
      .post('/v1/trabajo/employer/companies')
      .set(laia.auth)
      .send({ name: 'Taverna Laia', sector: 'hosteleria', city: 'Lleida', description: '' })
      .expect(201);
    const jobsUrl = `/v1/trabajo/employer/companies/${company.body.id}/jobs`;
    // Sin salario no se publica (TRA-33), y quien no es de la empresa no publica (EMP-01).
    const { salary: _salary, ...noSalary } = OFFER;
    await http().post(jobsUrl).set(laia.auth).send(noSalary).expect(400);
    await http().post(jobsUrl).set(marta.auth).send(OFFER).expect(403);
    await http()
      .post(jobsUrl)
      .set(laia.auth)
      .send({ ...OFFER, description: 'Antes de empezar tienes que pagar 40 € por el uniforme.' })
      .expect(403);
    const job = await http().post(jobsUrl).set(laia.auth).send(OFFER).expect(201);

    const found = await http().get('/v1/trabajo/jobs?q=ayudante').set(marta.auth).expect(200);
    expect(found.body.jobs).toHaveLength(1);
    expect(found.body.jobs[0].salary.agreement).toBe('Convenio de hostelería de Cataluña');
    await http().get('/v1/trabajo/jobs?sort=salary').set(marta.auth).expect(400);

    const applyUrl = `/v1/trabajo/jobs/${job.body.id}/applications`;
    const body = { coverLetter: 'Hola', answers: [] };
    const sent = await http().post(applyUrl).set(marta.auth).send(body).expect(201);
    const again = await http().post(applyUrl).set(marta.auth).send(body).expect(201);
    expect(again.body.id).toBe(sent.body.id);

    const applicantsUrl = `/v1/trabajo/employer/jobs/${job.body.id}/applicants`;
    await http().get(applicantsUrl).set(marta.auth).expect(403);
    const applicants = await http().get(applicantsUrl).set(laia.auth).expect(200);
    expect(applicants.body.applicants[0]).toMatchObject({
      status: 'vista',
      profile: { name: 'Marta Soler' },
    });
    const statusUrl = `/v1/trabajo/employer/applications/${sent.body.id}/status`;
    await http().put(statusUrl).set(marta.auth).send({ status: 'finalista' }).expect(403);
    await http().put(statusUrl).set(laia.auth).send({ status: 'enviada' }).expect(400);
    await http().put(statusUrl).set(laia.auth).send({ status: 'finalista' }).expect(204);
    const mine = await http().get('/v1/trabajo/applications').set(marta.auth).expect(200);
    expect(mine.body.applications[0].status).toBe('finalista');

    const log = await http()
      .get(`/v1/trabajo/employer/companies/${company.body.id}/activity`)
      .set(laia.auth)
      .expect(200);
    expect(log.body.activity.map((entry: { action: string }) => entry.action)).toEqual([
      'candidatura-actualizada',
      'oferta-publicada',
      'empresa-creada',
    ]);

    // La copia de datos lleva las candidaturas, y la baja las borra.
    await http().delete(`/v1/trabajo/applications/${sent.body.id}`).set(marta.auth).expect(204);
    const after = await http().get('/v1/trabajo/applications').set(marta.auth).expect(200);
    expect(after.body.applications).toEqual([]);
  });

  test('alertas y denuncias', async () => {
    await start('', { trabajo: true });
    const me = await verified('martasoler');
    const alert = await http()
      .post('/v1/trabajo/alerts')
      .set(me.auth)
      .send({ category: 'tecnologia' })
      .expect(201);
    const opened = await http()
      .post(`/v1/trabajo/alerts/${alert.body.id}/opening`)
      .set(me.auth)
      .expect(200);
    expect(opened.body.jobs).toHaveLength(2);
    await http().delete(`/v1/trabajo/alerts/${alert.body.id}`).set(me.auth).expect(204);

    const jobId = opened.body.jobs[0].id;
    await http()
      .post(`/v1/trabajo/jobs/${jobId}/reports`)
      .set(me.auth)
      .send({ reason: 'porque sí' })
      .expect(400);
    await http()
      .post(`/v1/trabajo/jobs/${jobId}/reports`)
      .set(me.auth)
      .send({ reason: 'pide-dinero' })
      .expect(204);
    const page = await http()
      .get(`/v1/trabajo/companies/${opened.body.jobs[0].company.id}`)
      .set(me.auth)
      .expect(200);
    expect(page.body).toMatchObject({ name: 'Nòmada Tech', verified: true });
  });
});
