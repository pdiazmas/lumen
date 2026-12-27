/** Lo que una medida de moderación impide, y lo que se intentaría para esquivarla (D-245). */
import { RankedCursorSchema } from '@lumen/contracts';
import {
  DAY,
  LAIA,
  MARTA,
  OFFER,
  POL,
  UNTIL_SHIFT,
  answersFor,
  env,
  finalist,
  identity,
  join,
  laiaCompany,
  later,
  noticesOf,
  offer,
  profile,
  sentShift,
  signedShift,
  trabajo,
} from './harness';

const EMPTY = { coverLetter: '', answers: [] };
const steady = (change: Parameters<typeof offer>[0] = {}) => offer({ questions: [], ...change });
const NURIA = '01900000-0000-7000-8000-000000000004';
const OTHERS = [1, 2, 3, 4].map((n) => `01900000-0000-7000-8000-00000000020${n}`);
const report = (accountId: string, jobId: string) =>
  trabajo().moderation.report(accountId, jobId, { reason: 'falsa' });
const refused = (code: string) => ({ code });

describe('Una medida de LUMEN (D-188)', () => {
  it('quien la tiene no traspasa la empresa ni la deja en herencia', async () => {
    const { id: company } = await laiaCompany();
    await join(company, POL, 'pol');
    const { id: job } = await trabajo().jobs.publish(LAIA, company, steady());
    identity.restricted.add(LAIA);
    await expect(trabajo().companies.transfer(LAIA, company, POL)).rejects.toMatchObject(
      refused('FORBIDDEN'),
    );
    await trabajo().purgeAccount(LAIA);
    identity.restricted.delete(LAIA);
    await expect(trabajo().jobs.company(MARTA, company)).rejects.toMatchObject(
      refused('NOT_FOUND'),
    );
    await expect(trabajo().jobs.get(MARTA, job)).rejects.toMatchObject(refused('NOT_FOUND'));
  });

  it('tampoco actúa desde la empresa de otra persona ni se inscribe ni paga por ella', async () => {
    const { id, company, applicationId, job } = await signedShift();
    await join(company.id, POL, 'pol');
    identity.restricted.add(POL);
    const forbidden = [
      () => trabajo().jobs.publish(POL, company.id, steady()),
      () => trabajo().jobs.reopen(POL, job.id),
      () => trabajo().applications.applicants(POL, job.id),
      () => trabajo().applications.setStatus(POL, applicationId, 'descartada'),
      () => trabajo().contracts.offer(POL, applicationId, OFFER),
      () => trabajo().applications.apply(POL, job.id, EMPTY),
      () =>
        trabajo().companies.create(POL, {
          name: 'Otra',
          sector: 'hosteleria',
          city: 'Lleida',
          description: '',
        }),
    ];
    for (const attempt of forbidden) {
      await expect(attempt()).rejects.toMatchObject(refused('FORBIDDEN'));
    }
    later(UNTIL_SHIFT);
    await expect(trabajo().contracts.pay(POL, id)).rejects.toMatchObject(refused('FORBIDDEN'));
    await expect(trabajo().contracts.cancel(POL, id)).rejects.toMatchObject(refused('FORBIDDEN'));
  });

  it('la oferta le dice a quien se inscribió que tiene un contrato por firmar', async () => {
    const { id, job } = await sentShift();
    expect(await trabajo().jobs.get(MARTA, job.id)).toMatchObject({ toSign: true });
    await trabajo().contracts.sign(MARTA, id);
    const signed = await trabajo().jobs.get(MARTA, job.id);
    expect(signed).toMatchObject({ signed: true });
    expect(signed).not.toHaveProperty('toSign');
  });

  it('quien responde paga lo firmado antes de la medida, y nadie firma después, ni su equipo', async () => {
    const { id, company } = await sentShift();
    await join(company.id, MARTA, 'marta', 'empleado');
    identity.restricted.add(LAIA);
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject(refused('JOB_CLOSED'));
    identity.restricted.delete(LAIA);
    identity.restricted.add(MARTA);
    await expect(trabajo().contracts.sign(MARTA, id)).rejects.toMatchObject(refused('JOB_CLOSED'));
    identity.restricted.delete(MARTA);
    await trabajo().contracts.sign(MARTA, id);
    identity.restricted.add(LAIA);
    later(UNTIL_SHIFT);
    expect((await trabajo().contracts.pay(LAIA, id)).paidAt).not.toBeNull();
  });
});

describe('Denuncias (TRA-36)', () => {
  it('tres del mismo equipo son una voz, y las de quien tiene una medida no cuentan', async () => {
    const { id: company } = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company, steady());
    const [boss, second, third, neighbour] = OTHERS as [string, string, string, string];
    await trabajo().profiles.save(boss, profile({ name: 'Rival' }));
    const rival = await trabajo().companies.create(boss, {
      name: 'Bar Rival',
      sector: 'hosteleria',
      city: 'Lleida',
      description: '',
    });
    for (const [i, member] of [second, third].entries()) {
      identity.usernames.set(`rival${i}`, member);
      await trabajo().profiles.save(member, profile());
      await trabajo().companies.addMember(boss, rival.id, {
        username: `rival${i}`,
        role: 'empleado',
      });
      await trabajo().companies.answerInvitation(member, rival.id, true);
    }
    identity.restricted.add(NURIA);
    for (const who of [boss, second, third, NURIA, neighbour]) await report(who, id);
    expect((await trabajo().jobs.get(MARTA, id)).open).toBe(true);
    await report(POL, id);
    await expect(trabajo().jobs.get(MARTA, id)).rejects.toMatchObject(refused('NOT_FOUND'));
    // Cambiar un punto o las mayúsculas no la convierte en otra.
    expect(await trabajo().moderation.hasHidden(company)).toBe(true);
    for (const change of [
      { title: 'AYUDANTE DE COCINA' },
      { description: 'Preparación de mise en place, y limpieza de partida!' },
    ]) {
      await expect(trabajo().jobs.publish(LAIA, company, steady(change))).rejects.toMatchObject(
        refused('CONTENT_REJECTED'),
      );
    }
  });
});

describe('Lo que ve cada parte', () => {
  it('de quien se descartó queda el nombre de aquel día y nada más', async () => {
    const { job, applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'descartada');
    await trabajo().profiles.save(
      MARTA,
      profile({ name: 'Otro nombre', headline: 'Otra vida', province: 'madrid' }),
    );
    const { applicants } = await trabajo().applications.applicants(LAIA, job.id);
    expect(applicants[0]!.profile).toMatchObject({
      name: 'Marta Vila',
      headline: 'Camarera con cinco años de sala',
      province: 'lleida',
      availability: 'no-disponible',
    });
  });

  it('dos contestaciones a la misma pregunta no cuelan una de fuera de las opciones', async () => {
    await trabajo().profiles.save(MARTA, profile());
    const { id, answers } = await answersFor('Azafato o azafata de congreso', ['Alto']);
    const extra = { questionId: answers[0]!.questionId, answer: 'Llámame al 600' };
    await expect(
      trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [extra, ...answers] }),
    ).rejects.toMatchObject(refused('VALIDATION_FAILED'));
  });

  it('la nota cuenta una vez por persona, y no la de un contrato sin efecto', async () => {
    const { id, company } = await signedShift();
    later(UNTIL_SHIFT);
    await trabajo().contracts.rate(MARTA, id, { stars: 1 });
    const rating = async () => (await trabajo().jobs.company(POL, company.id)).rating;
    expect(await rating()).toEqual({ average: 1, count: 1 });
    // Otro turno entre las dos: vale la última nota.
    const day = '2027-01-10';
    const { id: next } = await trabajo().jobs.publish(
      LAIA,
      company.id,
      steady({
        title: 'Otro turno',
        contract: 'turno',
        schedule: 'horas',
        shiftDate: day,
        salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
      }),
    );
    const sent = await trabajo().applications.apply(MARTA, next, EMPTY);
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    const deal = await trabajo().contracts.offer(LAIA, sent.id, { ...OFFER, startsOn: day });
    await trabajo().contracts.sign(MARTA, deal.id);
    later(DAY);
    await trabajo().contracts.rate(MARTA, deal.id, { stars: 5 });
    expect(await rating()).toEqual({ average: 5, count: 1 });
    await trabajo().contracts.cancel(LAIA, deal.id);
    await trabajo().contracts.cancel(MARTA, deal.id);
    expect(await rating()).toEqual({ average: 1, count: 1 });
  });
});

describe('Avisos que no molestan', () => {
  it('enviar y anular sin parar deja un aviso y se corta a los cinco del día', async () => {
    const { applicationId, id } = await sentShift();
    await trabajo().contracts.cancel(LAIA, id);
    for (let i = 0; i < 4; i += 1) {
      const again = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
      await trabajo().contracts.cancel(LAIA, again.id);
    }
    await expect(trabajo().contracts.offer(LAIA, applicationId, OFFER)).rejects.toMatchObject(
      refused('LIMIT_REACHED'),
    );
    expect((await noticesOf(MARTA)).filter((n) => n.startsWith('trabajo.voided'))).toHaveLength(1);
    later(DAY + 1);
    expect((await trabajo().contracts.offer(LAIA, applicationId, OFFER)).cancelled).toBeUndefined();
  });

  it('inscribirse y retirarse el mismo día es el mismo aviso para la empresa', async () => {
    const { job, applicationId } = await finalist();
    const ids = async () =>
      (await trabajo().center.notices!({ accountId: LAIA, sessionId: 's' }))
        .filter(({ kind }) => kind === 'trabajo.applicants')
        .map(({ id }) => id);
    const [before] = await ids();
    await trabajo().applications.withdraw(MARTA, applicationId);
    env.clock.offsetMs += 60_000;
    await trabajo().applications.apply(MARTA, job.id, EMPTY);
    expect(await ids()).toEqual([before]);
  });

  it('un cursor que no es un identificador se rechaza antes de llegar a la base', () => {
    expect(RankedCursorSchema.safeParse(`1_${'-'.repeat(36)}`).success).toBe(false);
    expect(RankedCursorSchema.safeParse(`1_${LAIA}`).success).toBe(true);
  });
});
