import { APP_CONTRACT, APP_CONTRACT_HEADER } from '@lumen/contracts';
import { citasAppHarness } from '../testing/citas-app';
import { JOB_PROFILE } from '../testing/trabajo';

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
      .send({ ...JOB_PROFILE, name: username })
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
    const nil = await person('nilroca');
    const base = await company(laia);
    await invite(base, laia, 'nilroca', 'gestor').expect(204);
    await http().get(`${base}/contracts`).set(nil.auth).expect(404);
    await http().delete(invitation(base)).set(nil.auth).expect(204);
    expect(await roles(nil)).toEqual([]);
    // Quien ha dicho que no descansa un mes antes de que se lo vuelvan a pedir.
    await invite(base, laia, 'nilroca', 'gestor').expect(409);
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

  /** Laia debe a Marta el turno de hoy, y tiene justo para pagarlo. */
  const owedShift = async () => {
    await start('', { trabajo: true, banco: true });
    const laia = await person('laiagiro');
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
    return { laia, marta, base, contract };
  };

  test('la cuenta no se borra con un turno firmado sin pagar; pagado, la empresa pasa al equipo', async () => {
    const { laia, base, contract } = await owedShift();
    const pol = await person('polvidal');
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
    await invite(base, laia, 'polvidal', 'empleado').expect(204);
    await http().post(invitation(base)).set(pol.auth).expect(204);
    // Solo quien ya es gestor puede heredarla.
    const role = `${base}/members/${pol.accountId}`;
    await http().put(role).set(pol.auth).send({ role: 'gestor' }).expect(403);
    await http().put(role).set(laia.auth).send({ role: 'propietario' }).expect(400);
    await http().put(role).set(laia.auth).send({ role: 'gestor' }).expect(204);
    await leave().expect(204);
    expect(await roles(pol)).toEqual(['propietario']);
  });

  test('con la cuenta cerrada se paga el turno que se debe, y entonces se borra', async () => {
    const { laia, marta, contract } = await owedShift();
    const settlement = async (auth: Person['auth']) =>
      (await http().get('/v1/trabajo/settlement').set(auth).expect(200)).body;
    expect(await settlement(marta.auth)).toMatchObject({
      toPay: [],
      toCollect: [{ id: contract.id }],
    });
    await identity().staff.close(laia.accountId);
    const { accessToken } = await identity().sessions.open(laia.accountId, {
      name: 'iPhone',
      platform: 'ios',
    });
    const auth = { Authorization: `Bearer ${accessToken}` };
    await http().get(`/v1/trabajo/contracts`).set(auth).expect(403);
    expect((await settlement(auth)).toPay).toMatchObject([{ id: contract.id }]);
    const leave = () => http().delete('/v1/account').set(auth).send({ confirm: true });
    expect((await leave().expect(409)).body.error.code).toBe('SHIFTS_UNPAID');
    await http()
      .post(`/v1/trabajo/employer/contracts/${contract.id}/payment`)
      .set(auth)
      .send({ idempotencyKey: key(3) })
      .expect(200);
    await leave().expect(204);
  });

  test('se corrige la empresa y la oferta, se reabre y se traspasa; la app antigua no recibe lo nuevo', async () => {
    await start('', { trabajo: true });
    const laia = await person('laiagiro');
    const pol = await person('polvidal');
    const base = await company(laia);
    await invite(base, laia, 'polvidal', 'gestor').expect(204);
    await http().post(invitation(base)).set(pol.auth).expect(204);
    const details = { name: 'Taverna Nova', sector: 'eventos', city: 'Lleida', description: '' };
    await http().put(base).set(pol.auth).send(details).expect(403);
    const edited = await http().put(base).set(laia.auth).send(details).expect(200);
    expect(edited.body).toMatchObject(details);

    const shiftPlan = { startsAt: '20:00', hours: 5, place: 'Carrer Major 1' };
    const offer = { ...SHIFT, shiftPlan };
    const { body: created } = await http()
      .post(`${base}/jobs`)
      .set(laia.auth)
      .send(offer)
      .expect(201);
    const jobUrl = `/v1/trabajo/employer/jobs/${created.id as string}`;
    const title = 'Refuerzo de cocina';
    await http()
      .put(jobUrl)
      .set(pol.auth)
      .send({ ...offer, title })
      .expect(200);
    await http().post(`${jobUrl}/closing`).set(laia.auth).expect(204);
    await http().post(`${jobUrl}/reopening`).set(laia.auth).expect(204);

    const seen = (path: string, app: Record<string, string>) =>
      http().get(path).set(laia.auth).set(app).expect(200);
    const now = { [APP_CONTRACT_HEADER]: String(APP_CONTRACT) };
    expect(
      (await seen(`/v1/trabajo/jobs?company=${base.split('/').at(-1)}`, now)).body.jobs,
    ).toMatchObject([{ title, open: true, shiftPlan }]);
    expect(
      (await seen(`/v1/trabajo/jobs?company=${base.split('/').at(-1)}`, {})).body.jobs[0].shiftPlan,
    ).toBeUndefined();
    const actions = async (app: Record<string, string>) =>
      (await seen(`${base}/activity`, app)).body.activity.map(
        (entry: { action: string }) => entry.action,
      );
    expect(await actions(now)).toEqual(
      expect.arrayContaining(['empresa-editada', 'oferta-editada', 'oferta-reabierta']),
    );
    expect(await actions({})).not.toContain('oferta-editada');

    const pass = (accountId: string) =>
      http().put(`${base}/owner`).set(laia.auth).send({ accountId });
    await pass(laia.accountId).expect(409);
    await pass(pol.accountId).expect(204);
    // Ofrecerla no la mueve: es de Pol cuando acepta.
    expect([await roles(laia), await roles(pol)]).toEqual([['propietario'], ['gestor']]);
    await http().post(`${base}/owner`).set(pol.auth).expect(204);
    expect([await roles(laia), await roles(pol)]).toEqual([['gestor'], ['propietario']]);
  });

  test('pagar turnos tiene un tope por hora', async () => {
    await start('', { trabajo: true });
    const laia = await person('laiagiro');
    const pay = () =>
      http()
        .post(`/v1/trabajo/employer/contracts/${key(9)}/payment`)
        .set(laia.auth)
        .send({ idempotencyKey: key(3) });
    for (let i = 0; i < 200; i += 1) await pay().expect(404);
    await pay().expect(429);
  });
});
