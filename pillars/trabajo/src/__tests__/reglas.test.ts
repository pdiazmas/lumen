/** Reglas que ninguna otra prueba veía romperse: dinero, permisos, baja y orden de los contratos. */
import { LumenError, shiftSpan, workDay, type ApplicantGroup } from '@lumen/contracts';
import {
  DAY,
  LAIA,
  MARTA,
  OFFER,
  POL,
  SHIFT_DAY,
  UNTIL_SHIFT,
  bank,
  env,
  finalist,
  handOver,
  join,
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

const refused = (code: string) => expect.objectContaining({ code });
const HOURLY = { minCents: 1100, maxCents: 1300, period: 'hora' as const, agreement: 'Hostelería' };
const shift = (shiftDate: string, change = {}) =>
  offer({
    title: `Turno del ${shiftDate}`,
    contract: 'turno',
    schedule: 'horas',
    shiftDate,
    questions: [],
    salary: HOURLY,
    ...change,
  });
const NIGHT = { startsAt: '20:00', hours: 5, place: 'Carrer Major' };

/** Laia publica, Marta se inscribe y le llega el contrato, sin firmar. */
const sent = async (companyId: string, input: ReturnType<typeof offer>, hours: number | null) => {
  const job = await trabajo().jobs.publish(LAIA, companyId, input);
  const { id } = await trabajo().applications.apply(MARTA, job.id, {
    coverLetter: 'Hola.',
    answers: [],
  });
  await trabajo().applications.setStatus(LAIA, id, 'finalista');
  const contract = await trabajo().contracts.offer(LAIA, id, {
    startsOn: input.shiftDate ?? workDay(env.clock.now(), 3),
    hours,
    terms: '',
  });
  return { job, applicationId: id, id: contract.id };
};

describe('Contratos y turnos (TRA-24, 26, 27)', () => {
  it('la oferta de un contrato firmado lo dice, y solo a quien lo firmó', async () => {
    const { job } = await signedShift();
    expect((await trabajo().jobs.get(MARTA, job.id)).signed).toBe(true);
    expect((await trabajo().jobs.get(LAIA, job.id)).signed).toBeUndefined();
  });

  it('pone lo que hay que firmar, luego lo próximo por fecha, lo que se debe y lo pagado', async () => {
    const { company } = await finalist();
    const days = ['2027-01-05', '2026-12-23', '2027-01-02', '2026-12-22', '2026-12-29'];
    const ids: Record<string, string> = {};
    for (const day of days) {
      const { id } = await sent(company.id, shift(day), 4);
      if (day !== '2026-12-29') await trabajo().contracts.sign(MARTA, id);
      ids[day] = id;
    }
    later(3 * DAY); // 24 de diciembre: el 22 y el 23 ya se han trabajado.
    await trabajo().contracts.pay(LAIA, ids['2026-12-22']!);
    const inOrder = async (size?: number) => {
      const seen: string[] = [];
      let after: string | undefined;
      do {
        const page = await trabajo().contracts.listMine(MARTA, after, size);
        seen.push(...page.contracts.map((contract) => contract.startsOn));
        after = page.next;
      } while (after);
      return seen;
    };
    const wanted = ['2026-12-29', '2027-01-02', '2027-01-05', '2026-12-23', '2026-12-22'];
    expect(await inOrder()).toEqual(wanted);
    expect(await inOrder(1)).toEqual(wanted);
    // La empresa ve antes lo que debe que lo que está por venir.
    const { contracts } = await trabajo().contracts.ofCompany(LAIA, company.id);
    expect(contracts.map((contract) => contract.startsOn)).toEqual([
      '2026-12-29',
      '2026-12-23',
      '2027-01-02',
      '2027-01-05',
      '2026-12-22',
    ]);
  });

  it('recuerda a la empresa los turnos que debe, hasta que los paga', async () => {
    const { id, company } = await signedShift();
    later(UNTIL_SHIFT);
    expect(await noticesOf(LAIA)).not.toContain('trabajo.owed:');
    later(DAY);
    const owed = async () =>
      (await trabajo().center.notices!({ accountId: LAIA, sessionId: 's' })).filter(
        ({ kind }) => kind === 'trabajo.owed',
      );
    expect(await owed()).toMatchObject([{ ref: company.id, others: 0 }]);
    expect((await trabajo().companies.mine(LAIA))[0]!.pending).toEqual({
      unpaid: 1,
      applicants: 0,
    });
    // Sin cuenta en Banco no le puede pagar: insistir no sirve.
    bank.without.add(MARTA);
    expect(await owed()).toEqual([]);
    bank.without.clear();
    await trabajo().contracts.pay(LAIA, id);
    expect(await owed()).toEqual([]);
    expect((await trabajo().companies.mine(LAIA))[0]!.pending).toBeUndefined();
  });

  it('las horas se hablan desde que empieza el turno, no desde que empieza el día (TRA-27)', async () => {
    const { company } = await finalist();
    const { id } = await sent(company.id, shift(SHIFT_DAY, { shiftPlan: NIGHT }), 5);
    await trabajo().contracts.sign(MARTA, id);
    const starts = shiftSpan(SHIFT_DAY, NIGHT).from;
    const until = (at: number) => later(at - env.clock.now().getTime());
    until(starts - DAY / 24);
    await expect(trabajo().contracts.agreeHours(LAIA, id, 7)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    until(starts);
    await trabajo().contracts.agreeHours(LAIA, id, 7);
    // El mismo día ya se contesta, y se paga.
    expect(await trabajo().contracts.agreeHours(MARTA, id, 7)).toMatchObject({ workedHours: 7 });
    expect((await trabajo().contracts.pay(LAIA, id)).paidAt).toBeTruthy();
  });

  it('avisa en la oferta de que ya hay otro turno firmado a esa hora', async () => {
    const { company } = await finalist();
    const first = await sent(company.id, shift(SHIFT_DAY, { shiftPlan: NIGHT }), 8);
    await trabajo().contracts.sign(MARTA, first.id);
    const at = (startsAt: string) =>
      trabajo().jobs.publish(
        LAIA,
        company.id,
        shift('2027-01-10', { title: startsAt, shiftPlan: { ...NIGHT, startsAt } }),
      );
    // Firmó 8 horas y no las 5 de la oferta: hasta las cuatro de la madrugada.
    const early = await at('03:00');
    const free = await at('04:00');
    expect((await trabajo().jobs.get(MARTA, early.id)).clash).toBe(true);
    expect((await trabajo().jobs.get(MARTA, free.id)).clash).toBeUndefined();
    expect((await trabajo().jobs.get(MARTA, first.job.id)).clash).toBeUndefined();
    expect((await trabajo().jobs.get(POL, early.id)).clash).toBeUndefined();
  });

  it('un empleado no paga turnos', async () => {
    const { id, company } = await signedShift();
    await join(company.id, POL, 'pol', 'empleado');
    later(UNTIL_SHIFT);
    await expect(trabajo().contracts.pay(POL, id)).rejects.toEqual(refused('FORBIDDEN'));
    expect(bank.paid).toEqual([]);
  });

  it('un pago rechazado no suelta el que otra persona del equipo tiene en marcha', async () => {
    const { id, company } = await signedShift();
    await join(company.id, POL, 'pol');
    later(UNTIL_SHIFT);
    await trabajo().contracts.cancel(LAIA, id);
    bank.refusal = new LumenError('INSUFFICIENT_FUNDS');
    bank.meanwhile = async () => {
      bank.meanwhile = null;
      // Mientras la Cartera contesta que no a Laia, Pol empieza a pagarlo.
      later(1000);
      await env.client.query('update trabajo.contracts set paying_at = $1 where id = $2', [
        env.clock.now(),
        id,
      ]);
    };
    await expect(trabajo().contracts.pay(LAIA, id)).rejects.toEqual(refused('INSUFFICIENT_FUNDS'));
    await expect(trabajo().contracts.cancel(MARTA, id)).rejects.toEqual(refused('CONFLICT'));
  });

  it('un puesto fijo ya empezado no se puede pedir que quede sin efecto', async () => {
    const { company } = await finalist();
    const fixed = await sent(company.id, offer({ contract: 'indefinido', questions: [] }), null);
    await trabajo().contracts.sign(MARTA, fixed.id);
    later(3 * DAY);
    await expect(trabajo().contracts.cancel(LAIA, fixed.id)).rejects.toEqual(refused('CONFLICT'));
  });

  it('un puesto temporal puede ser de un solo día', async () => {
    const { applicationId, job } = await finalist();
    await env.client.query(
      `update trabajo.jobs set contract = 'temporal', salary_period = 'anual',
      salary_min_cents = 1900000, salary_max_cents = 1900000, shift_day = null where id = $1`,
      [job.id],
    );
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const day = { startsOn: SHIFT_DAY, endsOn: SHIFT_DAY, hours: null, terms: '' };
    expect((await trabajo().contracts.offer(LAIA, applicationId, day)).endsOn).toBe(SHIFT_DAY);
  });
});

describe('Ofertas (TRA-05, 16, 33)', () => {
  it('con justo una página de resultados no ofrece más', async () => {
    const company = await laiaCompany();
    const fill = (from: number, to: number) =>
      env.client.query(
        `insert into trabajo.jobs (id, company_id, title, description, category, province, schedule,
          contract, salary_min_cents, salary_max_cents, salary_period, agreement, skills, questions,
          published_at)
        select ('00000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, 'Oferta ' || n, 'x',
          'educacion', 'girona', 'completa', 'indefinido', 1900000, 1900000, 'anual', 'Convenio',
          '{}', '[]', $2::timestamptz + n * interval '1 second'
        from generate_series($3::int, $4::int) n`,
        [company.id, env.clock.now(), from, to],
      );
    const found = () => trabajo().jobs.search(MARTA, { company: company.id });
    await fill(1, 60);
    expect(await found()).toMatchObject({ jobs: { length: 60 } });
    expect((await found()).next).toBeUndefined();
    await fill(61, 61);
    const { jobs, next } = await found();
    expect(jobs).toHaveLength(60);
    const rest = await trabajo().jobs.search(MARTA, { company: company.id, after: next });
    expect(rest.jobs.map((job) => job.title)).toEqual(['Oferta 1']);
    expect(rest.next).toBeUndefined();
  });

  it('con gente inscrita no se baja tampoco el sueldo máximo', async () => {
    const { job } = await finalist();
    await expect(
      trabajo().jobs.update(LAIA, job.id, {
        ...shift(SHIFT_DAY, { title: 'Refuerzo de barra' }),
        salary: { ...HOURLY, maxCents: 1200 },
      }),
    ).rejects.toEqual(refused('JOB_HAS_APPLICANTS'));
  });

  it('no reabre por debajo del salario mínimo ni por encima del tope de ofertas', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    await trabajo().jobs.close(LAIA, id);
    await env.client.query('update trabajo.jobs set salary_min_cents = 1000 where id = $1', [id]);
    await expect(trabajo().jobs.reopen(LAIA, id)).rejects.toEqual(refused('SALARY_BELOW_MINIMUM'));
    await env.client.query('update trabajo.jobs set salary_min_cents = 1900000 where id = $1', [
      id,
    ]);
    for (let n = 0; n < 20; n += 1) {
      await trabajo().jobs.publish(LAIA, company.id, offer({ title: `Puesto ${n}` }));
    }
    await expect(trabajo().jobs.reopen(LAIA, id)).rejects.toEqual(refused('LIMIT_REACHED'));
  });
});

describe('Candidaturas para la empresa (TRA-12, 28)', () => {
  it('se filtran por estado, con cuántas hay en cada uno', async () => {
    const { job, applicationId } = await finalist();
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await trabajo().applications.apply(POL, job.id, { coverLetter: '', answers: [] });
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const counts = { vista: 1, 'en-proceso': 0, finalista: 1, contratada: 0, descartada: 0 };
    const names = async (status?: ApplicantGroup) => {
      const { applicants, totals } = await trabajo().applications.applicants(LAIA, job.id, {
        status,
      });
      expect(totals).toEqual(counts);
      return applicants.map((applicant) => applicant.profile.name);
    };
    // Pol acaba de llegar y nadie le ha abierto: para la empresa es una de las nuevas.
    expect(await names('vista')).toEqual(['Pol']);
    expect(await names('finalista')).toEqual(['Marta Vila']);
    expect(await names('descartada')).toEqual([]);
    expect(await names()).toEqual(['Marta Vila', 'Pol']);
    // Con el contrato firmado deja de contar como finalista.
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    expect((await trabajo().applications.list(MARTA)).applications[0]).toMatchObject({
      hired: false,
      toSign: true,
    });
    await trabajo().contracts.sign(MARTA, id);
    Object.assign(counts, { finalista: 0, contratada: 1 });
    expect(await names('finalista')).toEqual([]);
    expect(await names('contratada')).toEqual(['Marta Vila']);
    expect((await trabajo().applications.list(MARTA)).applications[0]!.toSign).toBeUndefined();
  });

  it('dicen si la persona ya trabajó en la empresa, salvo si se ha descartado', async () => {
    const { company } = await signedShift();
    const again = await trabajo().jobs.publish(LAIA, company.id, shift('2027-01-16'));
    const { id } = await trabajo().applications.apply(MARTA, again.id, {
      coverLetter: '',
      answers: [],
    });
    const seen = async () =>
      (await trabajo().applications.applicants(LAIA, again.id)).applicants[0]!;
    // Firmado, pero aún no ha ido.
    expect((await seen()).workedBefore).toBeUndefined();
    later(UNTIL_SHIFT + DAY);
    expect((await seen()).workedBefore).toBe(1);
    await trabajo().applications.setStatus(LAIA, id, 'descartada');
    expect((await seen()).workedBefore).toBeUndefined();
  });

  it('de una descartada no se enseña la nota ni, si se retira, quedan sus respuestas', async () => {
    const { id, company } = await signedShift();
    later(UNTIL_SHIFT);
    await trabajo().contracts.rate(LAIA, id, { stars: 5 });
    const job = await trabajo().jobs.publish(LAIA, company.id, offer({ title: 'Sala' }));
    const sentIn = await trabajo().applications.apply(MARTA, job.id, {
      coverLetter: 'Hola.',
      answers: [{ questionId: job.questions[0]!.id, answer: 'Sí' }],
    });
    const seen = async () =>
      (await trabajo().applications.applicants(LAIA, job.id)).applicants[0]!.rating;
    expect(await seen()).toEqual({ average: 5, count: 1 });
    await trabajo().applications.setStatus(LAIA, sentIn.id, 'descartada');
    expect(await seen()).toBeNull();
    await trabajo().applications.withdraw(MARTA, sentIn.id);
    const { rows } = await env.client.query(
      'select answers, cover_letter from trabajo.applications where id = $1',
      [sentIn.id],
    );
    expect(rows).toEqual([{ answers: [], cover_letter: '' }]);
  });
});

describe('Baja y equipo (NUC-14, EMP-01)', () => {
  it('la baja borra las denuncias hechas', async () => {
    const [job] = await search(MARTA);
    await env.client.query(
      `insert into trabajo.reports (job_id, reporter_id, reason, at) values ($1, $2, 'falsa', now())`,
      [job!.id, MARTA],
    );
    await trabajo().purgeAccount(MARTA);
    expect((await env.client.query('select 1 from trabajo.reports')).rows).toEqual([]);
  });

  it('al cerrarse una empresa no quedan las respuestas de quien se inscribió', async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().profiles.save(MARTA, profile());
    await trabajo().applications.apply(MARTA, job.id, {
      coverLetter: 'Hola.',
      answers: [{ questionId: job.questions[0]!.id, answer: 'No' }],
    });
    await trabajo().purgeAccount(LAIA);
    const { rows } = await env.client.query('select answers, status from trabajo.applications');
    expect(rows).toEqual([{ answers: [], status: 'descartada' }]);
  });

  it('hereda el gestor activo con la cuenta más antigua', async () => {
    const company = await laiaCompany();
    const NURIA = '01900000-0000-7000-8000-000000000009';
    await join(company.id, NURIA, 'nuria');
    await join(company.id, POL, 'pol');
    await trabajo().purgeAccount(LAIA);
    expect(await trabajo().companies.role(POL, company.id)).toBe('propietario');
    expect(await trabajo().companies.role(NURIA, company.id)).toBe('gestor');
  });

  it('no se traspasa a quien ya tiene tres, y el traspaso suelta el restaurante', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    const restaurantId = '01900000-0000-7000-8000-0000000000aa';
    await trabajo().companies.setRestaurant(LAIA, company.id, restaurantId);
    const theirs = [];
    for (const name of ['Bar Pol', 'Cafè Pol', 'Forn Pol']) {
      theirs.push(
        await trabajo().companies.create(POL, {
          name,
          sector: 'hosteleria',
          city: 'Lleida',
          description: '',
        }),
      );
    }
    const transfer = () => handOver(LAIA, company.id, POL);
    await expect(transfer()).rejects.toEqual(refused('LIMIT_REACHED'));
    await env.client.query('delete from trabajo.members where company_id = $1', [theirs[0]!.id]);
    await transfer();
    expect(await trabajo().companies.idsOfRestaurant(restaurantId)).toEqual([]);
  });

  it('quien rechaza una invitación no recibe otra hasta pasados 30 días', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    await trabajo().companies.removeMember(LAIA, company.id, POL);
    later(2 * DAY);
    const invite = () =>
      trabajo().companies.addMember(LAIA, company.id, { username: 'pol', role: 'gestor' });
    await invite();
    await trabajo().companies.answerInvitation(POL, company.id, false);
    later(29 * DAY);
    await expect(invite()).rejects.toEqual(refused('CONFLICT'));
    later(2 * DAY);
    await invite();
  });

  it('una renuncia de hace más de una semana ya no avisa', async () => {
    const { id } = await signedShift();
    await trabajo().contracts.cancel(MARTA, id);
    expect(await noticesOf(LAIA)).toContain('trabajo.signed:renuncia');
    later(8 * DAY);
    expect(await noticesOf(LAIA)).not.toContain('trabajo.signed:renuncia');
  });

  it('de una finalista con contrato avisa el contrato, no la candidatura', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    expect(await noticesOf(MARTA)).toContain('trabajo.status:finalista');
    await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    expect(await noticesOf(MARTA)).not.toContain('trabajo.status:finalista');
  });

  it('mientras se anula un contrato no se puede reservar su pago', async () => {
    const { id } = await sentShift();
    await trabajo().contracts.sign(MARTA, id);
    await trabajo().contracts.cancel(LAIA, id);
    later(UNTIL_SHIFT);
    const { canReceive } = env.trabajo.ctx.wallet!;
    env.trabajo.ctx.wallet!.canReceive = async (ids) => {
      await trabajo().contracts.cancel(MARTA, id);
      return canReceive(ids);
    };
    try {
      await expect(trabajo().contracts.pay(LAIA, id)).rejects.toEqual(refused('CONFLICT'));
    } finally {
      env.trabajo.ctx.wallet!.canReceive = canReceive;
    }
    expect(bank.paid).toEqual([]);
  });
});

describe('Repetir tras perder la respuesta', () => {
  it('dos turnos del mismo día con otra hora o sueldo son dos ofertas', async () => {
    const { id: companyId } = await laiaCompany();
    const publish = async (change: Parameters<typeof offer>[0]) =>
      (await trabajo().jobs.publish(LAIA, companyId, shift(SHIFT_DAY, change))).id;
    const dinner = await publish({ shiftPlan: NIGHT });
    expect(await publish({ shiftPlan: NIGHT })).toBe(dinner);
    const lunch = await publish({ shiftPlan: { ...NIGHT, startsAt: '12:00' } });
    const paidMore = await publish({
      shiftPlan: NIGHT,
      salary: { ...HOURLY, minCents: 1250 },
    });
    expect(new Set([dinner, lunch, paidMore]).size).toBe(3);
  });

  it('la misma empresa y la misma carta no se crean dos veces', async () => {
    const first = await laiaCompany();
    expect((await laiaCompany()).id).toBe(first.id);
    later(DAY);
    // Pasado un rato ya no es un reintento: dos locales pueden llamarse igual.
    expect((await laiaCompany()).id).not.toBe(first.id);
    const letter = { title: 'Sala', text: 'Hola.' };
    const saved = await trabajo().letters.add(LAIA, letter);
    expect(await trabajo().letters.add(LAIA, letter)).toEqual(saved);
    await trabajo().letters.add(LAIA, { ...letter, text: 'Otra.' });
    expect(await trabajo().letters.list(LAIA)).toHaveLength(2);
  });

  it('aceptar otra vez la invitación vale; quien no estaba invitado sigue sin entrar', async () => {
    const { id } = await laiaCompany();
    await join(id, MARTA, 'marta');
    await expect(trabajo().companies.answerInvitation(MARTA, id, true)).resolves.toBeUndefined();
    await expect(trabajo().companies.answerInvitation(MARTA, id, false)).rejects.toEqual(
      refused('NOT_FOUND'),
    );
    await expect(trabajo().companies.answerInvitation(POL, id, true)).rejects.toEqual(
      refused('NOT_FOUND'),
    );
  });

  it('la misma nota vale; cambiarla, no', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    const rate = (stars: number) => trabajo().contracts.rate(LAIA, id, { stars });
    await rate(4);
    expect((await rate(4)).myRating).toBe(4);
    await expect(rate(1)).rejects.toEqual(refused('CONFLICT'));
  });

  it('la carta corregida llega mientras la empresa no la haya abierto', async () => {
    const { id: companyId } = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, companyId, shift(SHIFT_DAY));
    await trabajo().profiles.save(MARTA, profile());
    const apply = (coverLetter: string) =>
      trabajo().applications.apply(MARTA, job.id, { coverLetter, answers: [] });
    const read = async () =>
      (await trabajo().applications.applicants(LAIA, job.id)).applicants[0]!.coverLetter;
    await apply('Con una errata.');
    await apply('Corregida.');
    expect(await read()).toBe('Corregida.');
    await apply('Tarde.');
    expect(await read()).toBe('Corregida.');
  });
});
