/** Lo que pasa cuando hay mucho de todo, y lo que se deja de ver a tiempo (ronda 4, D-242). */
import { FRESH_MAX, mayExclude, type JobCreate } from '@lumen/contracts';
import { asksForbidden, looksFraudulent } from '../fraud';
import {
  DAY,
  LAIA,
  MARTA,
  OFFER,
  POL,
  SHIFT_DAY,
  env,
  finalist,
  laiaCompany,
  later,
  noticesOf,
  offer,
  profile,
  search,
  sentShift,
  signedShift,
  trabajo,
} from './harness';

const EMPTY = { coverLetter: '', answers: [] };
const steady = (change: Partial<JobCreate> = {}) => offer({ questions: [], ...change });
const person = (n: number) => `01900000-0000-7000-8000-${String(1000 + n).padStart(12, '0')}`;

describe('Listas largas', () => {
  const applied = async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, steady());
    for (const n of [0, 1, 2]) {
      await trabajo().profiles.save(person(n), profile({ name: `Persona ${n}` }));
      await trabajo().applications.apply(person(n), job.id, EMPTY);
    }
    return { company, job };
  };

  it('los finalistas van delante y se llega a todas las candidaturas', async () => {
    const { job } = await applied();
    const first = await trabajo().applications.applicants(LAIA, job.id);
    const oldest = first.applicants.at(-1)!;
    await trabajo().applications.setStatus(LAIA, oldest.id, 'finalista');
    // Cien personas más, todas después.
    await env.client.query(
      `
      insert into trabajo.profiles
      select ('01900000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, data, updated_at
      from trabajo.profiles, generate_series(1, 120) n where account_id = $1::uuid`,
      [person(1)],
    );
    await env.client.query(
      `
      insert into trabajo.applications
        (id, job_id, candidate_id, status, cover_letter, answers, created_at, updated_at)
      select ('ff900000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, $1::uuid,
        ('01900000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, 'enviada', '', '[]', now(), now()
      from generate_series(1, 120) n`,
      [job.id],
    );
    const page = await trabajo().applications.applicants(LAIA, job.id);
    expect(page.applicants[0]!.id).toBe(oldest.id);
    expect(page.applicants).toHaveLength(100);
    // Verlas cambia su estado, no su sitio: la página siguiente ni repite ni se salta a nadie.
    const rest = await trabajo().applications.applicants(LAIA, job.id, {
      after: page.next,
    });
    expect(rest.next).toBeUndefined();
    const ids = [...page.applicants, ...rest.applicants].map((a) => a.id);
    expect(new Set(ids).size).toBe(123);
    expect(
      (await trabajo().stats.ofCompany(LAIA, (await trabajo().companies.mine(LAIA))[0]!.id))
        .applications,
    ).toBe(123);
  });

  it('una oferta abierta no se pierde detrás de los turnos pasados', async () => {
    const { company, job } = await applied();
    const shift = await trabajo().jobs.publish(
      LAIA,
      company.id,
      steady({
        title: 'Turno',
        contract: 'turno',
        schedule: 'horas',
        shiftDate: '2026-12-22',
        salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
      }),
    );
    await env.client.query(
      `
      insert into trabajo.jobs (id, company_id, title, description, category, province, schedule,
        contract, shift_day, salary_min_cents, salary_max_cents, salary_period, agreement, skills,
        questions, published_at)
      select ('ff900000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, company_id, title,
        description, category, province, schedule, contract, shift_day, salary_min_cents,
        salary_max_cents, salary_period, agreement, skills, questions, published_at
      from trabajo.jobs, generate_series(1, 70) n where id = $1::uuid`,
      [shift.id],
    );
    later(3 * DAY);
    const page = await trabajo().jobs.ofCompany(LAIA, company.id);
    expect(page.jobs[0]).toMatchObject({ id: job.id, open: true });
    const rest = await trabajo().jobs.ofCompany(LAIA, company.id, page.next);
    expect(page.jobs.length + rest.jobs.length).toBe(72);
    expect(rest.next).toBeUndefined();
  });

  it('un aviso por oferta aunque otra tenga muchas más candidaturas', async () => {
    const { company } = await applied();
    const quiet = await trabajo().jobs.publish(LAIA, company.id, steady({ title: 'Sala' }));
    await trabajo().applications.apply(person(0), quiet.id, EMPTY);
    const notices = await trabajo().center.notices!({ accountId: LAIA, sessionId: 's' });
    expect(notices.map(({ kind, ref, others }) => [kind, ref === quiet.id, others])).toEqual(
      expect.arrayContaining([
        ['trabajo.applicants', true, 0],
        ['trabajo.applicants', false, 2],
      ]),
    );
  });

  it('la alerta cuenta hasta el tope y se abre por páginas', async () => {
    const { job } = await applied();
    const alert = await trabajo().alerts.add(MARTA, { q: 'cocina' });
    later(DAY);
    await env.client.query(
      `
      insert into trabajo.jobs (id, company_id, title, description, category, province, schedule,
        contract, salary_min_cents, salary_max_cents, salary_period, agreement, skills, questions,
        published_at)
      select ('ff900000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, company_id, title,
        description, category, province, schedule, contract, salary_min_cents, salary_max_cents,
        salary_period, agreement, skills, questions, $1::timestamptz
      from trabajo.jobs, generate_series(1, 130) n where id = $2::uuid`,
      [env.clock.now().toISOString(), job.id],
    );
    expect((await trabajo().alerts.list(MARTA))[0]!.fresh).toBe(FRESH_MAX);
    later(DAY);
    const page = await trabajo().alerts.open(MARTA, alert.id);
    expect(page.jobs).toHaveLength(60);
    expect(page.next).toBeDefined();
  });

  it('se busca sin tildes por el texto y por la empresa', async () => {
    await applied();
    const titles = async (q: string) => (await search(MARTA, { q })).map((found) => found.title);
    expect(await titles('PREPARACION partida')).toEqual(['Ayudante de cocina']);
    expect(await titles('taverna cocina')).toEqual(['Ayudante de cocina']);
    expect(await titles('taverna 100%')).toEqual([]);
  });
});

describe('Lo que se deja de ver', () => {
  it('de una persona descartada quedan el nombre y el estado', async () => {
    const { job, applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'descartada');
    await trabajo().profiles.save(MARTA, profile({ about: 'Escrito después' }));
    const [seen] = (await trabajo().applications.applicants(LAIA, job.id)).applicants;
    expect(seen).toMatchObject({
      status: 'descartada',
      coverLetter: '',
      answers: [],
      rating: null,
      profile: { name: 'Marta Vila', about: '', experience: [], skills: [] },
    });
  });

  it('al retirarse, el contrato que no firmó pierde su nombre y sus condiciones', async () => {
    const { applicationId, company } = await sentShift();
    await trabajo().applications.withdraw(MARTA, applicationId);
    const [left] = (await trabajo().contracts.ofCompany(LAIA, company.id)).contracts;
    expect(left).toMatchObject({ workerName: '', terms: '' });
    expect(left!.workerGone).toBeUndefined();
  });

  it('una empresa sin nadie deja de verse y no guarda lo que le mandaron', async () => {
    const { company, job } = await finalist();
    await env.client.query(`update trabajo.applications set cover_letter = 'Algo mío'`);
    await trabajo().purgeAccount(LAIA);
    await expect(trabajo().jobs.company(POL, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // Quien se inscribió sigue viendo la oferta, cerrada, y se entera.
    expect((await trabajo().jobs.get(MARTA, job.id)).open).toBe(false);
    expect(await noticesOf(MARTA)).toEqual(['trabajo.status:descartada']);
    const { rows } = await env.client.query(
      `select cover_letter, city, c.description from trabajo.applications, trabajo.companies c
       where c.id = $1::uuid`,
      [company.id],
    );
    expect(rows).toEqual([{ cover_letter: '', city: '', description: '' }]);
  });

  it('«Responde en» se calla si hace meses que no contesta', async () => {
    const { company, applicationId } = await finalist();
    later(DAY);
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const hours = async () =>
      (await trabajo().companies.mine(LAIA)).find((c) => c.id === company.id)!.responseHours;
    expect(await hours()).toBe(24);
    later(91 * DAY);
    expect(await hours()).toBeNull();
  });
});

describe('Retiradas y denuncias (TRA-36, TRV-07)', () => {
  it('la empresa se entera de que se ha retirado sola, y por qué; si lo decide LUMEN, también', async () => {
    const { job } = await finalist();
    for (const n of [0, 1, 2]) {
      await trabajo().moderation.report(person(n), job.id, { reason: 'discriminatoria' });
    }
    expect(await noticesOf(LAIA)).toContain('trabajo.hidden:null');
    expect(await trabajo().jobs.get(LAIA, job.id)).toMatchObject({
      underReview: true,
      reportedFor: ['discriminatoria'],
    });
    await trabajo().moderation.remove('oferta', job.id);
    const removed = await trabajo().jobs.get(LAIA, job.id);
    expect(removed).toMatchObject({ removed: true });
    expect(removed.underReview).toBeUndefined();
    expect(await noticesOf(LAIA)).not.toContain('trabajo.hidden:null');
    await trabajo().moderation.restore('oferta', job.id);
    expect((await trabajo().jobs.get(MARTA, job.id)).open).toBe(true);
  });

  it('una empresa se denuncia entera, y nunca desde dentro', async () => {
    const { id } = await laiaCompany();
    expect(await trabajo().moderation.reportCompany(MARTA, id)).toEqual({
      accountId: LAIA,
      text: expect.stringContaining('Tapas y vermut.'),
    });
    expect((await trabajo().moderation.evidence('cuenta', id)).text).toContain('Taverna Laia');
    await expect(trabajo().moderation.reportCompany(LAIA, id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(trabajo().moderation.reportCompany(MARTA, person(0))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Turnos y contratos', () => {
  /** Otro turno de Laia para Marta, con el contrato enviado. */
  const another = async (companyId: string, shiftDate: string, startsAt: string, hours: number) => {
    const { id } = await trabajo().jobs.publish(
      LAIA,
      companyId,
      steady({
        title: `Turno ${startsAt}`,
        contract: 'turno',
        schedule: 'horas',
        shiftDate,
        shiftPlan: { startsAt, hours, place: '' },
        salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
      }),
    );
    const sent = await trabajo().applications.apply(MARTA, id, EMPTY);
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    return trabajo().contracts.offer(LAIA, sent.id, { startsOn: shiftDate, hours, terms: '' });
  };

  it('no se firman dos turnos que se pisan, tampoco pasada la medianoche', async () => {
    const { company } = await signedShift();
    const night = await another(company.id, SHIFT_DAY, '22:00', 5);
    await trabajo().contracts.sign(MARTA, night.id);
    const clash = await another(company.id, '2027-01-10', '02:00', 4);
    await expect(trabajo().contracts.sign(MARTA, clash.id)).rejects.toMatchObject({
      code: 'SHIFT_OVERLAP',
    });
    const next = await another(company.id, '2027-01-10', '03:00', 4);
    expect((await trabajo().contracts.sign(MARTA, next.id)).workerSignedAt).not.toBeNull();
    // Dos firmas a la vez de turnos que se pisan: solo entra una.
    const [a, b] = [
      await another(company.id, '2027-01-12', '10:00', 4),
      await another(company.id, '2027-01-12', '12:00', 4),
    ];
    const both = await Promise.allSettled(
      [a, b].map(({ id }) => trabajo().contracts.sign(MARTA, id)),
    );
    expect(both.map((done) => done.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('el contrato dice si es temporal y hasta cuándo', async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, steady());
    await trabajo().profiles.save(MARTA, profile());
    const { id } = await trabajo().applications.apply(MARTA, job.id, EMPTY);
    await trabajo().applications.setStatus(LAIA, id, 'finalista');
    const terms = { startsOn: SHIFT_DAY, hours: null, terms: '' };
    await expect(
      trabajo().contracts.offer(LAIA, id, { ...terms, endsOn: '2027-01-08' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(
      await trabajo().contracts.offer(LAIA, id, { ...terms, endsOn: '2027-06-30' }),
    ).toMatchObject({ jobContract: 'temporal', endsOn: '2027-06-30' });
  });

  it('un turno no lleva fecha de fin', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const sent = await trabajo().contracts.offer(LAIA, applicationId, {
      ...OFFER,
      endsOn: SHIFT_DAY,
    });
    expect(sent.jobContract).toBe('turno');
    expect(sent.endsOn).toBeUndefined();
  });
});

describe('Preguntas y frases que excluyen', () => {
  it.each([
    '¿Qué edad tienes?',
    '¿Tienes alguna discapacidad?',
    'Tens fills?',
    '¿Cuál es tu nacionalidad?',
    'Are you pregnant?',
    'Quant cobraves a l’última feina?',
    '¿Estás soltera?',
    '¿Tomas medicación?',
    '¿Estás sindicado?',
    'How old are you?',
    'Do you have children?',
    'Quina edat tens?',
    '¿Has estado de baja este año?',
    '¿Cuánto cobrabas antes?',
    'What was your last salary?',
    'De quin país d’origen ets?',
  ])('no deja preguntar «%s»', (text) => expect(asksForbidden(text)).toBe(true));

  it.each([
    '¿Sabes hacer una nómina actual con A3?',
    '¿Has gestionado alguna baja médica en RR. HH.?',
    '¿En qué enfermedad te has especializado?',
    '¿Tienes permiso de trabajo?',
    '¿Eres mayor de 18 años?',
    '¿Qué salario te gustaría?',
    'Tens carnet de conduir?',
    'Do you have a work permit?',
    '¿Has trabajado con niños?',
    '¿Tienes experiencia con personas mayores?',
  ])('deja preguntar «%s»', (text) => expect(asksForbidden(text)).toBe(false));

  it.each([
    'La empresa paga 100 € al mes para el uniforme.',
    'Paga extra de 300 euros y formación a cargo de la empresa.',
    'Te pagamos 50 € de material.',
  ])('una ventaja no es un fraude: «%s»', (text) => expect(looksFraudulent(text)).toBe(false));

  it('pagar para trabajar lo sigue siendo', () => {
    expect(looksFraudulent('Tienes que pagar 50 € para el uniforme')).toBe(true);
    expect(looksFraudulent('Paga 100 euros por la formación y empieza')).toBe(true);
  });

  it.each([
    'Chica joven, buena presencia',
    'Solo mujeres',
    'Menores de 30 años',
    'Abstenerse embarazadas',
    'Sin cargas familiares',
    'Busquem noia per a botiga',
    'Young woman wanted',
  ])('avisa de «%s»', (text) => expect(mayExclude(text)).toBe(true));

  it.each([
    'Menos de 30 horas a la semana',
    'Grupos de hasta 25 personas',
    'Atención a niños menores de 12 años',
    'Azafato o azafata de congreso',
    'Turno de hasta 40 € la hora',
    'Entrega en menos de 45 minutos',
  ])('no avisa de «%s»', (text) => expect(mayExclude(text)).toBe(false));
});
