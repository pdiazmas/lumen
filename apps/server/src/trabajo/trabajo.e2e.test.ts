import { citasAppHarness } from '../testing/citas-app';
import { FOOD_BUSINESS } from '../testing/negocio';
import { JOB_PROFILE } from '../testing/trabajo';

/** El hoy del reloj de prueba de Trabajo: el turno se firma, se paga y se valora el mismo día. */
const TODAY = '2026-12-21';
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

  /** La empresa de Laia; hace falta su perfil profesional. */
  const tavern = (auth: Record<string, string>) =>
    http()
      .post('/v1/trabajo/employer/companies')
      .set(auth)
      .send({ name: 'Taverna Laia', sector: 'hosteleria', city: 'Lleida', description: '' })
      .expect(201);

  test('sin sesión no hay nada, y con el pilar apagado las rutas no existen', async () => {
    await start('', { trabajo: true });
    await http().get('/v1/trabajo/jobs').expect(401);
    const me = await user('martasoler');
    // Con sesión pero sin la edad verificada, Trabajo no enseña nada salvo el estado propio (NUC-06).
    await http().get('/v1/trabajo/jobs').set(me.auth).expect(403);
    await http().get('/v1/trabajo/profile').set(me.auth).expect(200);
    await verify(me.auth);
    await http().get('/v1/trabajo/jobs').set(me.auth).expect(200);
  });

  test('en la versión pública (Social y Tienda) Trabajo responde 404', async () => {
    await start('social,tienda', { trabajo: true });
    const me = await user('martasoler');
    await http().get('/v1/trabajo/jobs').set(me.auth).expect(404);
    await http().get('/v1/trabajo/employer/companies').set(me.auth).expect(404);
  });

  test('el perfil exige identidad verificada y rechaza campos desconocidos', async () => {
    await start('', { trabajo: true });
    const me = await user('martasoler');
    await http().put('/v1/trabajo/profile').set(me.auth).send(JOB_PROFILE).expect(403);
    await verify(me.auth);
    await http()
      .put('/v1/trabajo/profile')
      .set(me.auth)
      .send({ ...JOB_PROFILE, datingBio: 'no' })
      .expect(400);
    await http().put('/v1/trabajo/profile').set(me.auth).send(JOB_PROFILE).expect(200);
    const state = await http().get('/v1/trabajo/profile').set(me.auth).expect(200);
    expect(state.body.profile).toMatchObject({ name: 'Marta Soler', openToWork: true });
  });

  test('buscar, inscribirse una vez y seguir el estado; la empresa publica y selecciona', async () => {
    await start('', { trabajo: true });
    const marta = await verified('martasoler');
    const laia = await verified('laiagiro');
    await http().put('/v1/trabajo/profile').set(marta.auth).send(JOB_PROFILE).expect(200);
    await http()
      .put('/v1/trabajo/profile')
      .set(laia.auth)
      .send({ ...JOB_PROFILE, name: 'Laia Giró' })
      .expect(200);

    const company = await tavern(laia.auth);
    const jobsUrl = `/v1/trabajo/employer/companies/${company.body.id}/jobs`;
    // Sin salario no se publica (TRA-33), y quien no es de la empresa no publica (EMP-01).
    const { salary: _salary, ...noSalary } = OFFER;
    await http().post(jobsUrl).set(laia.auth).send(noSalary).expect(400);
    await http().post(jobsUrl).set(marta.auth).send(OFFER).expect(404);
    await http()
      .post(jobsUrl)
      .set(laia.auth)
      .send({ ...OFFER, description: 'Antes de empezar tienes que pagar 40 € por el uniforme.' })
      .expect(422);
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
    await http().get(applicantsUrl).set(marta.auth).expect(404);
    const applicants = await http().get(applicantsUrl).set(laia.auth).expect(200);
    expect(applicants.body.applicants[0]).toMatchObject({
      status: 'vista',
      profile: { name: 'Marta Soler' },
    });
    const statusUrl = `/v1/trabajo/employer/applications/${sent.body.id}/status`;
    await http().put(statusUrl).set(marta.auth).send({ status: 'finalista' }).expect(404);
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
    // La página siguiente empieza después del último apunte que se dio.
    const rest = await http()
      .get(`/v1/trabajo/employer/companies/${company.body.id}/activity`)
      .query({ after: log.body.activity[1].id })
      .set(laia.auth)
      .expect(200);
    expect(rest.body).toEqual({ activity: [log.body.activity[2]] });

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

    // Una empresa entera se denuncia igual, y las listas solo siguen desde donde se dijo.
    const laia = await verified('laiagiro');
    await http().put('/v1/trabajo/profile').set(laia.auth).send(JOB_PROFILE).expect(200);
    const { body: company } = await tavern(laia.auth);
    const report = `/v1/trabajo/companies/${company.id}/reports`;
    await http().post(report).set(me.auth).send({ reason: 'falsa' }).expect(204);
    await http().post(report).set(laia.auth).send({ reason: 'falsa' }).expect(403);
    const jobs = `/v1/trabajo/employer/companies/${company.id}/jobs`;
    await http().get(`${jobs}?after=${jobId}`).set(laia.auth).expect(400);
    await http().get(`${jobs}?after=0_${jobId}`).set(laia.auth).expect(200);

    // Una pregunta que no se puede hacer no se publica y dice cuál es el problema.
    const asked = await http()
      .post(jobs)
      .set(laia.auth)
      .send({ ...OFFER, questions: [{ text: '¿Qué edad tienes?', options: null }] })
      .expect(422);
    expect(asked.body.error.code).toBe('QUESTION_NOT_ALLOWED');
  });

  test('turno: contrato, firma, pago por la Cartera una sola vez y valoraciones (TRA-24, 26 a 28)', async () => {
    await start('', { trabajo: true, banco: true });
    const marta = await verified('martasoler');
    const laia = await verified('laiagiro');
    const opening = {
      address: 'Carrer Major 1, Lleida',
      employment: 'empleado',
      acceptTerms: true,
    };
    for (const person of [marta, laia]) {
      await http().post('/v1/banco/account').set(person.auth).send(opening).expect(201);
    }
    const key = (n: number) => `01900000-0000-7000-8000-00000000050${n}`;
    await http()
      .post('/v1/banco/topups')
      .set(laia.auth)
      .send({ amountCents: 10_000, source: 'tarjeta', idempotencyKey: key(1) })
      .expect(201);
    await http().put('/v1/trabajo/profile').set(marta.auth).send(JOB_PROFILE).expect(200);
    await http().put('/v1/trabajo/profile').set(laia.auth).send(JOB_PROFILE).expect(200);
    const company = await tavern(laia.auth);
    const shift = {
      ...OFFER,
      title: 'Refuerzo de barra',
      schedule: 'horas',
      contract: 'turno',
      shiftDate: TODAY,
      salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
    };
    const job = await http()
      .post(`/v1/trabajo/employer/companies/${company.body.id}/jobs`)
      .set(laia.auth)
      .send(shift)
      .expect(201);
    const sent = await http()
      .post(`/v1/trabajo/jobs/${job.body.id}/applications`)
      .set(marta.auth)
      .send({ coverLetter: '', answers: [] })
      .expect(201);
    await http()
      .put(`/v1/trabajo/employer/applications/${sent.body.id}/status`)
      .set(laia.auth)
      .send({ status: 'finalista' })
      .expect(204);
    const offerUrl = `/v1/trabajo/employer/applications/${sent.body.id}/contract`;
    const terms = { startsOn: TODAY, hours: 5, terms: '' };
    await http().post(offerUrl).set(marta.auth).send(terms).expect(404);
    await http()
      .post(offerUrl)
      .set(laia.auth)
      .send({ ...terms, hours: 40 })
      .expect(400);
    // La persona rechaza el primero y la empresa le envía otro.
    const refused = await http().post(offerUrl).set(laia.auth).send(terms).expect(201);
    const cancelUrl = `/v1/trabajo/contracts/${refused.body.id}/cancellation`;
    await http().post(cancelUrl).set(marta.auth).expect(200);
    const contract = await http().post(offerUrl).set(laia.auth).send(terms).expect(201);
    expect(contract.body.totalCents).toBe(5500);

    const payUrl = `/v1/trabajo/employer/contracts/${contract.body.id}/payment`;
    await http()
      .post(payUrl)
      .set(laia.auth)
      .send({ idempotencyKey: key(2) })
      .expect(409);
    await http()
      .post(`/v1/trabajo/contracts/${contract.body.id}/signature`)
      .set(laia.auth)
      .expect(404);
    await http()
      .post(`/v1/trabajo/contracts/${contract.body.id}/signature`)
      .set(marta.auth)
      .expect(200);
    await http()
      .post(payUrl)
      .set(marta.auth)
      .send({ idempotencyKey: key(2) })
      .expect(404);
    await http()
      .post(payUrl)
      .set(laia.auth)
      .send({ idempotencyKey: key(2) })
      .expect(200);
    await http()
      .post(payUrl)
      .set(laia.auth)
      .send({ idempotencyKey: key(3) })
      .expect(200);
    const balance = async (auth: Record<string, string>) =>
      (await http().get('/v1/banco/account').set(auth).expect(200)).body.account.balanceCents;
    expect(await balance(laia.auth)).toBe(4500);
    expect(await balance(marta.auth)).toBe(5500);

    const statsUrl = `/v1/trabajo/employer/companies/${company.body.id}/stats`;
    await http().get(statsUrl).set(marta.auth).expect(404);
    const stats = await http().get(statsUrl).set(laia.auth).expect(200);
    expect(stats.body).toMatchObject({ applications: 1, contractsSigned: 1, paidCents: 5500 });

    const rateUrl = `/v1/trabajo/contracts/${contract.body.id}/ratings`;
    await http().post(rateUrl).set(marta.auth).send({ stars: 6, comment: '' }).expect(400);
    await http()
      .post(rateUrl)
      .set(marta.auth)
      .send({ stars: 5, comment: 'Buen ambiente' })
      .expect(200);
    await http().post(rateUrl).set(marta.auth).send({ stars: 1, comment: '' }).expect(409);
    const page = await http()
      .get(`/v1/trabajo/companies/${company.body.id}`)
      .set(marta.auth)
      .expect(200);
    expect(page.body.rating).toEqual({ average: 5, count: 1 });
    const mine = await http().get('/v1/trabajo/contracts').set(marta.auth).expect(200);
    expect(mine.body.contracts[0]).toMatchObject({ side: 'trabajador', myRating: 5 });
  });

  test('una empresa solo se enlaza con un restaurante propio y sus ofertas salen en él (TRA-29)', async () => {
    await start('', { trabajo: true, comida: true });
    const laia = await verified('laiagiro');
    const marta = await verified('martasoler');
    await http().put('/v1/trabajo/profile').set(laia.auth).send(JOB_PROFILE).expect(200);
    const company = await tavern(laia.auth);
    const base = `/v1/trabajo/employer/companies/${company.body.id}`;
    await http().post(`${base}/jobs`).set(laia.auth).send(OFFER).expect(201);
    const house = {
      name: 'Taverna Laia',
      cuisine: 'catalana',
      priceLevel: 2,
      description: '',
      address: 'Carrer de Baix 3',
      prepMinutes: 20,
      delivery: false,
      pickup: true,
      deliveryFeeCents: 0,
      opensAt: '00:00',
      closesAt: '00:00',
      seats: 0,
      business: FOOD_BUSINESS,
    };
    // Sin decir quién vende no se abre (NUC-06).
    await http()
      .post('/v1/comida/owner/restaurants')
      .set(laia.auth)
      .send({ ...house, business: undefined })
      .expect(400);
    const own = await http().post('/v1/comida/owner/restaurants').set(laia.auth).send(house);
    const foreign = await http()
      .post('/v1/comida/owner/restaurants')
      .set(marta.auth)
      .send({ ...house, address: 'Carrer de la Pau 9' });
    expect([own.status, foreign.status]).toEqual([201, 201]);
    const link = (restaurantId: string | null) =>
      http().put(`${base}/restaurant`).set(laia.auth).send({ restaurantId });
    // El restaurante de otra persona no se puede usar: sería suplantarlo.
    await link(foreign.body.id).expect(404);
    await link(own.body.id).expect(204);
    const jobsUrl = `/v1/trabajo/restaurants/${own.body.id}/jobs`;
    const shown = await http().get(jobsUrl).set(marta.auth).expect(200);
    expect(shown.body.jobs).toMatchObject([{ title: OFFER.title, open: true }]);
    await link(null).expect(204);
    expect((await http().get(jobsUrl).set(marta.auth).expect(200)).body.jobs).toEqual([]);
  });

  test('guarda cartas de presentación y entrega el CV en PDF del perfil (TRA-02)', async () => {
    await start('', { trabajo: true });
    const me = await verified('martasoler');
    await http().get('/v1/trabajo/profile/cv').set(me.auth).expect(404);
    await http().put('/v1/trabajo/profile').set(me.auth).send(JOB_PROFILE).expect(200);
    const cv = await http().get('/v1/trabajo/profile/cv?lang=ca').set(me.auth).expect(200);
    expect(cv.body.fileName).toMatch(/^cv-[a-z0-9-]+\.pdf$/);
    expect(Buffer.from(cv.body.base64, 'base64').subarray(0, 8).toString()).toBe('%PDF-1.4');
    await http().get('/v1/trabajo/profile/cv?lang=fr').set(me.auth).expect(400);

    const letter = { title: 'Sala', text: 'Me gusta el trato con la gente.' };
    await http()
      .post('/v1/trabajo/letters')
      .set(me.auth)
      .send({ ...letter, extra: 1 })
      .expect(400);
    const saved = await http().post('/v1/trabajo/letters').set(me.auth).send(letter).expect(201);
    const other = await verified('laiagiro');
    await http().delete(`/v1/trabajo/letters/${saved.body.id}`).set(other.auth).expect(404);
    const mine = await http().get('/v1/trabajo/letters').set(me.auth).expect(200);
    expect(mine.body.letters).toEqual([{ id: saved.body.id, ...letter }]);
    expect((await http().get('/v1/trabajo/letters').set(other.auth).expect(200)).body).toEqual({
      letters: [],
    });
    await http().get('/v1/trabajo/letters').expect(401);
  });
});
