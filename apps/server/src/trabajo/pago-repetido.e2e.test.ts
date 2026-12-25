import type { Trabajo } from '@lumen/trabajo';
import { citasAppHarness } from '../testing/citas-app';
import { TRABAJO } from './tokens';

const PROFILE = {
  name: 'Marta Soler',
  headline: 'Camarera con cinco años de sala',
  about: '',
  province: 'lleida',
  experience: [],
  education: [],
  skills: [],
  languages: [],
  availability: 'inmediata',
  openToWork: true,
};
const TODAY = '2026-12-21';
const key = (n: number) => `01900000-0000-7000-8000-00000000050${n}`;

/**
 * TRB-10-1 con la Cartera de verdad: el pago se hace, la respuesta se pierde y, antes de repetirlo,
 * la persona que cobró bloquea a quien pagó. El turno no se puede cobrar dos veces.
 */
describe('un pago hecho no se repite aunque el reintento se rechace (TRA-27)', () => {
  const { start, http, user, verify, service, identity } = citasAppHarness();

  test('la segunda persona del equipo no vuelve a pagar el turno', async () => {
    await start('', { trabajo: true, banco: true });
    const people = [];
    for (const [i, username] of ['laiagiro', 'polvidal', 'martasoler'].entries()) {
      const { auth, accountId } = await user(username);
      await verify(auth);
      await http().put('/v1/trabajo/profile').set(auth).send(PROFILE).expect(200);
      await http()
        .post('/v1/banco/account')
        .set(auth)
        .send({ address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true })
        .expect(201);
      if (username !== 'martasoler')
        await http()
          .post('/v1/banco/topups')
          .set(auth)
          .send({ amountCents: 10_000, source: 'tarjeta', idempotencyKey: key(i) })
          .expect(201);
      people.push({ auth, id: accountId });
    }
    const [laia, pol, marta] = people as [
      (typeof people)[0],
      (typeof people)[0],
      (typeof people)[0],
    ];
    const trabajo = service<Trabajo>(TRABAJO);
    const { id: companyId } = await trabajo.companies.create(laia.id, {
      name: 'Taverna Laia',
      sector: 'hosteleria',
      city: 'Lleida',
      description: '',
    });
    await trabajo.companies.addMember(laia.id, companyId, { username: 'polvidal', role: 'gestor' });
    await trabajo.companies.answerInvitation(pol.id, companyId, true);
    const job = await trabajo.jobs.publish(laia.id, companyId, {
      title: 'Refuerzo de barra',
      description: 'Barra por la noche.',
      category: 'hosteleria',
      province: 'lleida',
      schedule: 'horas',
      contract: 'turno',
      shiftDate: TODAY,
      salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
      skills: [],
      questions: [],
    });
    const sent = await trabajo.applications.apply(marta.id, job.id, {
      coverLetter: '',
      answers: [],
    });
    await trabajo.applications.setStatus(laia.id, sent.id, 'finalista');
    const offer = { startsOn: TODAY, hours: 5, terms: '' };
    const { id } = await trabajo.contracts.offer(laia.id, sent.id, offer);
    await trabajo.contracts.sign(marta.id, id);

    const pay = (auth: Record<string, string>) =>
      http()
        .post(`/v1/trabajo/employer/contracts/${id}/payment`)
        .set(auth)
        .send({ idempotencyKey: key(9) });
    const wallet = trabajo.ctx.wallet!;
    const real = wallet.pay;
    wallet.pay = async (...args) => {
      await real(...args);
      throw new Error('Conexión cortada');
    };
    await pay(laia.auth).expect(500);
    wallet.pay = real;
    await identity().blocks.block(marta.id, laia.id);
    await pay(laia.auth);
    await pay(pol.auth);

    const balance = async (auth: Record<string, string>) =>
      (await http().get('/v1/banco/account').set(auth).expect(200)).body.account.balanceCents;
    expect(await balance(marta.auth)).toBe(5500);
  });
});
