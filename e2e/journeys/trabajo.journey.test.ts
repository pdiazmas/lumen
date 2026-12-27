import { citasAppHarness } from '@lumen/server/testing';
import { bank, thisMonth } from './bank';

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

/** El hoy del reloj de prueba de Trabajo: el turno se trabaja, se paga y se valora ese día. */
const TODAY = '2026-12-21';

/**
 * Recorrido «primer empleo» (puerta de la fase 7, TRV-06): una empresa publica un turno con su
 * salario, una persona se inscribe, llega a finalista, firma el contrato, cobra el turno en su
 * cuenta de Banco y las dos partes se valoran.
 */
describe('recorrido de Trabajo', () => {
  const harness = citasAppHarness();
  const { start, http } = harness;

  test('de la oferta al turno cobrado en la Cartera', async () => {
    await start('', { trabajo: true });
    const { client, balance, nextKey } = bank(harness);
    const marta = await client('martasoler');
    const laia = await client('laiagiro', 10_000);
    for (const person of [marta, laia]) {
      await http().put('/v1/trabajo/profile').set(person.auth).send(PROFILE).expect(200);
    }
    const company = await http()
      .post('/v1/trabajo/employer/companies')
      .set(laia.auth)
      .send({ name: 'Taverna Laia', sector: 'hosteleria', city: 'Lleida', description: '' })
      .expect(201);
    const job = await http()
      .post(`/v1/trabajo/employer/companies/${company.body.id}/jobs`)
      .set(laia.auth)
      .send({
        title: 'Refuerzo de barra',
        description: 'Servicio de barra el sábado por la noche.',
        category: 'hosteleria',
        province: 'lleida',
        schedule: 'horas',
        contract: 'turno',
        shiftDate: TODAY,
        salary: { minCents: 1_100, maxCents: 1_100, period: 'hora', agreement: 'Hostelería' },
        skills: ['sala'],
        questions: [],
      })
      .expect(201);

    const search = await http().get('/v1/trabajo/jobs?q=barra').set(marta.auth).expect(200);
    expect(search.body.jobs.some((j: { id: string }) => j.id === job.body.id)).toBe(true);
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
    const contract = await http()
      .post(`/v1/trabajo/employer/applications/${sent.body.id}/contract`)
      .set(laia.auth)
      .send({ startsOn: TODAY, hours: 5, terms: '' })
      .expect(201);
    await http()
      .post(`/v1/trabajo/contracts/${contract.body.id}/signature`)
      .set(marta.auth)
      .expect(200);
    await http()
      .post(`/v1/trabajo/employer/contracts/${contract.body.id}/payment`)
      .set(laia.auth)
      .send({ idempotencyKey: nextKey() })
      .expect(200);

    expect(await balance(marta.auth)).toBe(5_500);
    expect(await balance(laia.auth)).toBe(4_500);
    const month = await http()
      .get(`/v1/banco/summary?month=${thisMonth()}`)
      .set(marta.auth)
      .expect(200);
    expect(month.body.receivedCents).toBe(5_500);

    const rateUrl = `/v1/trabajo/contracts/${contract.body.id}/ratings`;
    await http().post(rateUrl).set(marta.auth).send({ stars: 5, comment: '' }).expect(200);
    await http().post(rateUrl).set(laia.auth).send({ stars: 4, comment: '' }).expect(200);
    const page = await http()
      .get(`/v1/trabajo/companies/${company.body.id}`)
      .set(marta.auth)
      .expect(200);
    expect(page.body.rating).toEqual({ average: 5, count: 1 });
  });
});
