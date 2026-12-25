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
/** El hoy del reloj de prueba de Trabajo. */
const TODAY = '2026-12-21';
const SHIFT = {
  title: 'Refuerzo de barra',
  description: 'Servicio de barra por la noche.',
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'horas',
  contract: 'turno',
  shiftDate: TODAY,
  salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
  skills: [],
  questions: [],
};
const key = (n: number) => `01900000-0000-7000-8000-00000000050${n}`;

describe('equipo, baja y pagos de Trabajo por la API (EMP-01, SEG-36, NUC-14, TRA-27)', () => {
  const { start, http, user, verify, identity } = citasAppHarness();
  type Person = Awaited<ReturnType<typeof user>>;

  const person = async (username: string) => {
    const someone = await user(username);
    await verify(someone.auth);
    await http()
      .put('/v1/trabajo/profile')
      .set(someone.auth)
      .send({ ...PROFILE, name: username })
      .expect(200);
    return someone;
  };
  const company = async (owner: Person) => {
    const { body } = await http()
      .post('/v1/trabajo/employer/companies')
      .set(owner.auth)
      .send({ name: 'Taverna Laia', sector: 'hosteleria', city: 'Lleida', description: '' })
      .expect(201);
    return `/v1/trabajo/employer/companies/${body.id as string}`;
  };
  const roles = async (who: Person) =>
    (
      await http().get('/v1/trabajo/employer/companies').set(who.auth).expect(200)
    ).body.companies.map((own: { role: string }) => own.role);
  const invite = (base: string, owner: Person, username: string, role: string) =>
    http().post(`${base}/members`).set(owner.auth).send({ username, role });
  const invitation = (base: string) =>
    base.replace('/employer/companies/', '/employer/invitations/');

  test('se entra al aceptar, se borra al rechazar, y nadie quita a otro sin ser la dueña', async () => {
    await start('', { trabajo: true });
    const laia = await person('laiagiro');
    const pol = await person('polvidal');
    const marta = await person('martasoler');
    const base = await company(laia);
    await invite(base, laia, 'polvidal', 'gestor').expect(204);
    await http().get(`${base}/contracts`).set(pol.auth).expect(404);
    await http().delete(invitation(base)).set(pol.auth).expect(204);
    expect(await roles(pol)).toEqual([]);
    for (const [who, role] of [
      ['polvidal', 'gestor'],
      ['martasoler', 'empleado'],
    ] as const) {
      await invite(base, laia, who, role).expect(204);
    }
    await http().post(invitation(base)).set(pol.auth).expect(204);
    await http().post(invitation(base)).set(marta.auth).expect(204);
    expect([await roles(pol), await roles(marta)]).toEqual([['gestor'], ['empleado']]);

    await http().delete(`${base}/members/${pol.accountId}`).set(marta.auth).expect(403);
    await http().get(`${base}/contracts`).set(marta.auth).expect(403);
    expect(await roles(pol)).toEqual(['gestor']);
    await http().delete(`${base}/members/${pol.accountId}`).set(laia.auth).expect(204);
    expect(await roles(pol)).toEqual([]);
  });

  test('con bloqueo no se puede invitar a esa persona (SEG-43)', async () => {
    await start('', { trabajo: true });
    const laia = await person('laiagiro');
    const pol = await person('polvidal');
    const base = await company(laia);
    await identity().blocks.block(pol.accountId, laia.accountId);
    await invite(base, laia, 'polvidal', 'gestor').expect(404);
  });

  test('la cuenta no se borra con un turno firmado sin pagar; pagado, la empresa pasa al equipo', async () => {
    await start('', { trabajo: true, banco: true });
    const laia = await person('laiagiro');
    const pol = await person('polvidal');
    const marta = await person('martasoler');
    for (const { auth } of [laia, marta]) {
      await http()
        .post('/v1/banco/account')
        .set(auth)
        .send({ address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true })
        .expect(201);
    }
    await http()
      .post('/v1/banco/topups')
      .set(laia.auth)
      .send({ amountCents: 5500, source: 'tarjeta', idempotencyKey: key(1) })
      .expect(201);
    const base = await company(laia);
    const job = await http().post(`${base}/jobs`).set(laia.auth).send(SHIFT).expect(201);
    const sent = await http()
      .post(`/v1/trabajo/jobs/${job.body.id}/applications`)
      .set(marta.auth)
      .send({ coverLetter: '', answers: [] })
      .expect(201);
    const application = `/v1/trabajo/employer/applications/${sent.body.id}`;
    await http()
      .put(`${application}/status`)
      .set(laia.auth)
      .send({ status: 'finalista' })
      .expect(204);
    const { body: contract } = await http()
      .post(`${application}/contract`)
      .set(laia.auth)
      .send({ startsOn: TODAY, hours: 5, terms: '' })
      .expect(201);
    await http().post(`/v1/trabajo/contracts/${contract.id}/signature`).set(marta.auth).expect(200);

    const leave = () => http().delete('/v1/account').set(laia.auth).send({ confirm: true });
    const refused = await leave().expect(409);
    expect(refused.body.error.code).toBe('SHIFTS_UNPAID');
    // La negativa llega antes de borrar nada: la empresa y su saldo siguen ahí.
    expect(await roles(laia)).toEqual(['propietario']);
    await http()
      .post(`/v1/trabajo/employer/contracts/${contract.id}/payment`)
      .set(laia.auth)
      .send({ idempotencyKey: key(2) })
      .expect(200);
    await invite(base, laia, 'polvidal', 'gestor').expect(204);
    await http().post(invitation(base)).set(pol.auth).expect(204);
    await leave().expect(204);
    expect(await roles(pol)).toEqual(['propietario']);
  });

  test('pagar turnos tiene un tope por hora', async () => {
    await start('', { trabajo: true });
    const laia = await person('laiagiro');
    const pay = () =>
      http()
        .post(`/v1/trabajo/employer/contracts/${key(9)}/payment`)
        .set(laia.auth)
        .send({ idempotencyKey: key(3) });
    for (let i = 0; i < 30; i += 1) await pay().expect(404);
    await pay().expect(429);
  });
});
