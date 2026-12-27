import { JobCreateSchema, MINIMUM_WAGE, salaryFloorCents, type JobCreate } from '@lumen/contracts';
import { assertCompanyName, asksForbidden, looksFraudulent } from '../fraud';
import {
  DAY,
  HOUR,
  LAIA,
  MARTA,
  POL,
  SHIFT_DAY,
  UNTIL_SHIFT,
  finalist,
  identity,
  job,
  join,
  laiaCompany,
  later,
  offer,
  profile,
  respondIn,
  responseHours,
  search,
  trabajo,
} from './harness';

const HOURLY = { minCents: 1100, maxCents: 1300, period: 'hora' as const, agreement: 'Hostelería' };
const shift = (change: Partial<JobCreate> = {}) =>
  offer({
    title: 'Barra',
    contract: 'turno',
    schedule: 'horas',
    shiftDate: SHIFT_DAY,
    questions: [],
    salary: HOURLY,
    ...change,
  });

const OTHER = '01900000-0000-7000-8000-000000000004';

describe('Filtro de fraude y de preguntas (TRA-36)', () => {
  it.each([
    'Tienes que pagar\n50 euros por el material',
    'Tienes que pagar antes de la incorporación la cantidad simbólica de cincuenta euros por el material',
    'Tienes que pаgar 50 euros por el material',
    'Hay una cuota de inscripción de 20 euros'.normalize('NFD'),
    'Tienes que pa\u200Cgar 50 euros por el material',
    'Abona 60 € por el curso.',
    'Escríbenos por WhatsApp al 612 345 678',
    'Telegram @reclutador_oficial',
    'Más información en wa.me/34612345678',
    'Envíanos una foto de tu DNI por las dos caras',
    'Necesitamos tu IBAN y copia del pasaporte',
  ])('frena «%s»', (text) => expect(looksFraudulent(text)).toBe(true));

  it.each([
    'Vas a cobrar en caja, preparar pedidos y pagar a proveedores; nosotros ponemos la formación',
    'Contable: pagar facturas y gestión de proveedores',
    'Camarera: facilita al cliente el datáfono para la tarjeta',
    'Atiendes la caja, indicas al cliente el importe y cobras con tarjeta',
    'Se paga al acabar el turno. Formación a cargo de la empresa.',
  ])('deja pasar «%s»', (text) => expect(looksFraudulent(text)).toBe(false));

  it.each(['¿Estás embarazada?', '¿Tienes hijos?', '¿Cuánto cobrabas antes?', 'Estado civil'])(
    'no deja preguntar «%s»',
    (text) => expect(asksForbidden(text)).toBe(true),
  );
  it.each(['¿Tienes carné de manipulador?', '¿Qué sueldo te gustaría?', '¿Tienes coche?'])(
    'deja preguntar «%s»',
    (text) => expect(asksForbidden(text)).toBe(false),
  );

  it('mira también las opciones, el convenio y las habilidades', async () => {
    const company = await laiaCompany();
    const publish = (change: Partial<JobCreate>) =>
      trabajo().jobs.publish(LAIA, company.id, offer(change));
    const bad = 'Hay una cuota de inscripción';
    for (const change of [
      { questions: [{ text: '¿Aceptas?', options: ['Sí', bad] }] },
      { salary: { ...offer().salary, agreement: bad } },
      { skills: [bad.toLowerCase()] },
    ]) {
      await expect(publish(change)).rejects.toMatchObject({ code: 'CONTENT_REJECTED' });
    }
    await expect(
      publish({ questions: [{ text: '¿Tienes hijos?', options: null }] }),
    ).rejects.toMatchObject({ code: 'QUESTION_NOT_ALLOWED' });
  });

  it('una empresa no se llama como LUMEN ni como otra ya verificada', async () => {
    for (const name of ['LUMEN Empleo', 'L U M E N', 'Lúmen']) {
      expect(() => assertCompanyName(name)).toThrow();
    }
    expect(() => assertCompanyName('Illumenia')).not.toThrow();
    await trabajo().profiles.save(LAIA, profile());
    await expect(
      trabajo().companies.create(LAIA, {
        name: 'NÒMADA  tech',
        sector: 'tecnologia',
        city: 'Barcelona',
        description: '',
      }),
    ).rejects.toMatchObject({ code: 'CONTENT_REJECTED' });
  });
});

describe('Turnos y salario al publicar (TRA-16, TRA-24, TRA-33)', () => {
  it('el turno lleva día y precio por hora; lo demás va por año', () => {
    const ok = (change: Partial<JobCreate>) => JobCreateSchema.safeParse(shift(change)).success;
    expect(ok({})).toBe(true);
    expect(ok({ shiftDate: null })).toBe(false);
    expect(ok({ salary: { ...HOURLY, period: 'anual' } })).toBe(false);
    expect(ok({ salary: { ...HOURLY, maxCents: 60_000 } })).toBe(false);
    expect(JobCreateSchema.safeParse(offer({ salary: HOURLY })).success).toBe(false);
    expect(ok({ salary: { ...HOURLY, agreement: '\u200B\u200B\u200B' } })).toBe(false);
  });

  it('no se publica por debajo del salario mínimo del año en que se trabaja', async () => {
    const company = await laiaCompany();
    const salary = { ...offer().salary, minCents: 600_000 };
    await expect(trabajo().jobs.publish(LAIA, company.id, offer({ salary }))).rejects.toMatchObject(
      { code: 'VALIDATION_FAILED' },
    );
    // A media jornada no hay cifra anual que comparar.
    await expect(
      trabajo().jobs.publish(LAIA, company.id, offer({ salary, schedule: 'parcial' })),
    ).resolves.toBeTruthy();
    const full = { schedule: 'completa', period: 'anual' } as const;
    expect(salaryFloorCents(full, '2026-12-31')).toBeLessThan(salaryFloorCents(full, '2027-01-01'));
    // Si falla aquí: el salario mínimo del año que viene ya se puede publicar turnos con él. Añadir su
    // fila a MINIMUM_WAGE.
    const now = new Date();
    const needed = now.getUTCMonth() === 11 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
    expect(MINIMUM_WAGE[0].year).toBeGreaterThanOrEqual(needed);
    expect(salaryFloorCents(full, '2031-01-01')).toBe(salaryFloorCents(full, '2027-01-01'));
    expect(salaryFloorCents(full, '2020-01-01')).toBe(salaryFloorCents(full, '2026-01-01'));
  });

  it('un turno pasado ni se publica, ni sale, ni admite candidaturas', async () => {
    const company = await laiaCompany();
    const publish = (shiftDate: string) =>
      trabajo().jobs.publish(LAIA, company.id, shift({ shiftDate }));
    await expect(publish('2026-12-20')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const { id } = await publish(SHIFT_DAY);
    const titles = async () =>
      (await search(MARTA, { contract: 'turno', category: 'hosteleria' })).map(
        (card) => card.title,
      );
    // El mismo día aún se ve; al día siguiente en Madrid, ya no.
    later(UNTIL_SHIFT);
    expect(await titles()).toEqual(['Barra']);
    later(11 * 3_600_000);
    expect(await titles()).toEqual([]);
    expect((await trabajo().jobs.get(MARTA, id)).open).toBe(false);
    expect((await trabajo().stats.ofCompany(LAIA, company.id)).openJobs).toBe(0);
    await trabajo().profiles.save(MARTA, profile());
    await expect(
      trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [] }),
    ).rejects.toMatchObject({ code: 'JOB_CLOSED' });
  });

  it('veinte ofertas abiertas a la vez como mucho, también si llegan juntas', async () => {
    const company = await laiaCompany();
    const publish = (i: number) =>
      trabajo().jobs.publish(LAIA, company.id, offer({ title: `Puesto ${i}` }));
    for (let i = 0; i < 19; i += 1) await publish(i);
    const last = await Promise.allSettled([publish(19), publish(20)]);
    expect(last.filter((r) => r.status === 'rejected')).toMatchObject([
      { reason: { code: 'LIMIT_REACHED' } },
    ]);
  });
});

describe('Estados de una candidatura (TRA-12, TRA-20)', () => {
  it('no vuelve atrás, y dos personas a la vez no se pisan', async () => {
    const { applicationId } = await finalist();
    const move = (status: 'vista' | 'en-proceso' | 'finalista' | 'descartada') =>
      trabajo().applications.setStatus(LAIA, applicationId, status);
    await move('en-proceso');
    await move('en-proceso');
    await expect(move('vista')).rejects.toMatchObject({ code: 'CONFLICT' });
    const both = await Promise.allSettled([move('finalista'), move('descartada')]);
    expect(both.some((r) => r.status === 'fulfilled')).toBe(true);
    const [mine] = (await trabajo().applications.list(MARTA)).applications;
    expect(['finalista', 'descartada']).toContain(mine!.status);
  });

  it('el tiempo de respuesta es la mediana de lo que tarda en decidir', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    const sent = await respondIn(id, [2, 3, 4, 50]);
    // Con cuatro respuestas aún no se dice nada.
    expect(await responseHours()).toBeNull();
    await respondIn(
      (await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [], title: 'Pinche' })))
        .id,
      [60],
    );
    expect(await responseHours()).toBe(4);
    // Pasar a finalista no es otra respuesta.
    later(50 * HOUR);
    await trabajo().applications.setStatus(LAIA, sent[0]!.id, 'finalista');
    expect(await responseHours()).toBe(4);
  });

  it('lo que nadie contesta también cuenta, y lo de hace meses ya no', async () => {
    const company = await laiaCompany();
    const publish = async (title: string) =>
      (await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [], title }))).id;
    const silent = await publish('Pinche');
    for (const who of [MARTA, POL, OTHER]) {
      await trabajo().profiles.save(who, profile());
      await trabajo().applications.apply(who, silent, { coverLetter: '', answers: [] });
    }
    later(8 * DAY);
    await respondIn(await publish('Cocinera'), [1, 1]);
    // Dos contestadas en una hora y tres que llevan más de una semana esperando.
    expect(await responseHours()).toBeGreaterThan(7 * 24);
    later(100 * DAY);
    await respondIn(await publish('Camarero'), [5, 5, 5, 5, 5]);
    expect(await responseHours()).toBe(5);
  });

  it('retirar la de otra persona es «no encontrada», aunque ya esté contratada', async () => {
    const { applicationId } = await finalist();
    await expect(trabajo().applications.withdraw(POL, applicationId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Equipo e invitaciones (EMP-01, SEG-36, SEG-43)', () => {
  it('la invitación enseña el usuario escrito, nunca el nombre, y rechazarla no lo deja', async () => {
    const company = await laiaCompany();
    identity.usernames.set('marta', MARTA);
    await trabajo().profiles.save(MARTA, profile({ name: 'Marta Secreta' }));
    await trabajo().companies.addMember(LAIA, company.id, { username: 'marta', role: 'gestor' });
    expect((await trabajo().companies.team(LAIA, company.id))[1]!.name).toBe('@marta');
    await trabajo().companies.answerInvitation(MARTA, company.id, false);
    const log = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(log[0]).toMatchObject({ action: 'invitacion-rechazada', subject: '' });
    expect(JSON.stringify(log)).not.toMatch(/Secreta|@marta/);
  });

  it('con bloqueo no se invita ni se escribe, y el candidato sigue en la lista', async () => {
    const { applicationId, company, job: published } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'en-proceso');
    const chat = async () =>
      (await trabajo().applications.applicants(LAIA, published.id)).applicants[0]!.chatWith;
    expect(await chat()).toBe(MARTA);
    identity.blocked.add(`${MARTA}|${LAIA}`);
    expect(await chat()).toBeNull();
    identity.usernames.set('marta', MARTA);
    await expect(
      trabajo().companies.addMember(LAIA, company.id, { username: 'marta', role: 'gestor' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('un gestor se va solo; la propietaria no puede, y nadie echa a otro sin serlo', async () => {
    const company = await laiaCompany();
    await join(company.id, MARTA, 'marta');
    await join(company.id, POL, 'pol', 'empleado');
    await expect(trabajo().companies.removeMember(MARTA, company.id, POL)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await trabajo().companies.removeMember(POL, company.id, POL);
    expect(await trabajo().companies.mine(POL)).toEqual([]);
    await expect(trabajo().companies.removeMember(LAIA, company.id, LAIA)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('un empleado ve la empresa y sus ofertas, pero no publica, ni ve candidatos, ni el equipo', async () => {
    const { company, job: published } = await finalist();
    await join(company.id, POL, 'pol', 'empleado');
    expect((await trabajo().companies.mine(POL))[0]!.role).toBe('empleado');
    expect((await trabajo().jobs.ofCompany(POL, company.id)).jobs).toHaveLength(1);
    const forbidden: (() => Promise<unknown>)[] = [
      () => trabajo().jobs.publish(POL, company.id, offer()),
      () => trabajo().jobs.close(POL, published.id),
      () => trabajo().applications.applicants(POL, published.id),
      () => trabajo().companies.team(POL, company.id),
      () => trabajo().companies.activity(POL, company.id),
      () => trabajo().stats.ofCompany(POL, company.id),
      () => trabajo().companies.setRestaurant(POL, company.id, null),
    ];
    for (const attempt of forbidden) {
      await expect(attempt()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('la propietaria cambia el rol de alguien, también invitado, y nadie más', async () => {
    const company = await laiaCompany();
    await join(company.id, MARTA, 'marta');
    await join(company.id, POL, 'pol', 'empleado');
    const change = (who: string, whom: string, role: 'gestor' | 'empleado') =>
      trabajo().companies.setRole(who, company.id, whom, { role });
    await expect(change(MARTA, POL, 'gestor')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(change(LAIA, LAIA, 'empleado')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await change(LAIA, POL, 'gestor');
    await change(LAIA, POL, 'gestor');
    await change(LAIA, MARTA, 'empleado');
    expect((await trabajo().companies.mine(POL))[0]!.role).toBe('gestor');
    await expect(trabajo().companies.team(MARTA, company.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const log = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(log.slice(0, 2)).toMatchObject([
      { action: 'rol-empleado', subject: 'marta' },
      { action: 'rol-gestor', subject: 'pol' },
    ]);
    await trabajo().companies.transfer(LAIA, company.id, POL);
  });

  it('tres empresas propias como mucho; que te inviten a otras no cuenta', async () => {
    const company = await laiaCompany();
    await join(company.id, POL, 'pol');
    const create = (name: string) =>
      trabajo().companies.create(POL, {
        name,
        sector: 'comercio',
        city: 'Lleida',
        description: '',
      });
    for (const name of ['Una', 'Dos', 'Tres']) await create(name);
    await expect(create('Cuatro')).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    expect(await trabajo().companies.mine(POL)).toHaveLength(4);
  });
});

describe('Oferta retirada por denuncias (TRA-36)', () => {
  it('el equipo la ve «en revisión», queda en su registro y no se puede contratar por ella', async () => {
    const { applicationId, company, job: published } = await finalist();
    await expect(
      trabajo().moderation.report(LAIA, published.id, { reason: 'falsa' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    for (const n of [5, 6, 7]) {
      await trabajo().moderation.report(`01900000-0000-7000-8000-00000000000${n}`, published.id, {
        reason: 'falsa',
      });
    }
    await expect(trabajo().jobs.get(POL, published.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await trabajo().jobs.get(LAIA, published.id)).toMatchObject({
      open: false,
      underReview: true,
    });
    expect(await trabajo().jobs.get(MARTA, published.id)).not.toHaveProperty('underReview');
    expect((await trabajo().jobs.ofCompany(LAIA, company.id)).jobs[0]).toMatchObject({
      underReview: true,
    });
    const [last] = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(last).toMatchObject({ action: 'oferta-retirada', actorName: '' });
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await expect(
      trabajo().contracts.offer(LAIA, applicationId, { startsOn: SHIFT_DAY, hours: 5, terms: '' }),
    ).rejects.toMatchObject({ code: 'JOB_CLOSED' });
  });
});

describe('Copia de datos entera (NUC-13)', () => {
  it('lleva carta, respuestas, empresas y denuncias', async () => {
    const company = await laiaCompany();
    const published = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().profiles.save(MARTA, profile());
    await trabajo().applications.apply(MARTA, published.id, {
      coverLetter: 'Me encantaría.',
      answers: [{ questionId: published.questions[0]!.id, answer: 'Sí' }],
    });
    const { id } = await job('Mozo o moza de almacén');
    await trabajo().moderation.report(MARTA, id, { reason: 'falsa' });
    later(DAY);
    expect(await trabajo().exportAccount(MARTA)).toMatchObject({
      applications: [{ company: 'Taverna Laia', status: 'enviada' }],
      applicationForms: [{ coverLetter: 'Me encantaría.', answers: [{ answer: 'Sí' }] }],
      reports: [{ reason: 'falsa' }],
    });
    expect((await trabajo().exportAccount(LAIA))?.teams).toEqual([
      {
        company: 'Taverna Laia',
        role: 'propietario',
        pending: false,
        sector: 'hosteleria',
        city: 'Lleida',
        description: 'Tapas y vermut.',
      },
    ]);
  });
});
