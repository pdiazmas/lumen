import { JobCreateSchema } from '@lumen/contracts';
import { looksFraudulent } from '../fraud';
import {
  HOUR,
  LAIA,
  MARTA,
  OFFER,
  POL,
  UNTIL_SHIFT,
  answersFor,
  bank,
  env,
  finalist,
  identity,
  job,
  laiaCompany,
  DAY,
  later,
  offer,
  profile,
  trabajo,
  search,
} from './harness';

describe('Perfil profesional (TRA-01, TRA-03)', () => {
  it('no existe hasta que se guarda, y guarda las habilidades sin repetir', async () => {
    expect(await trabajo().profiles.get(MARTA)).toBeNull();
    const saved = await trabajo().profiles.save(MARTA, profile());
    expect(saved.skills).toEqual(['sala', 'catalán']);
    expect((await trabajo().profiles.get(MARTA))?.openToWork).toBe(true);
    await trabajo().profiles.save(MARTA, profile({ openToWork: false }));
    expect((await trabajo().profiles.get(MARTA))?.openToWork).toBe(false);
  });
});

describe('Solo personas adultas verificadas (NUC-06)', () => {
  it('sin identidad verificada no hay perfil, y sin perfil no hay candidaturas ni empresas', async () => {
    identity.unverified.add(POL);
    await expect(trabajo().profiles.save(POL, profile())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await trabajo().profiles.get(POL)).toBeNull();
  });
});

describe('Empresas que no atiende nadie', () => {
  it('sus ofertas no se ven ni admiten candidaturas mientras su propietaria tiene una medida', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    await trabajo().profiles.save(MARTA, profile());
    const seen = async (viewer: string) =>
      (await search(viewer, { company: company.id })).map((card) => card.id);
    identity.inactive.add(LAIA);
    expect(await seen(MARTA)).toEqual([]);
    expect(await seen(LAIA)).toEqual([id]);
    const missing = { code: 'NOT_FOUND' };
    await expect(trabajo().jobs.get(MARTA, id)).rejects.toMatchObject(missing);
    await expect(trabajo().jobs.company(MARTA, company.id)).rejects.toMatchObject(missing);
    await expect(
      trabajo().applications.apply(MARTA, id, { answers: [] } as never),
    ).rejects.toMatchObject({ code: 'JOB_CLOSED' });
    // Las de prueba, sin propietario, se siguen viendo.
    expect((await search(MARTA, {})).length).toBeGreaterThan(0);
    identity.inactive.delete(LAIA);
    expect(await seen(MARTA)).toEqual([id]);
  });
});

describe('Búsqueda de ofertas (TRA-05, TRA-11, TRA-33)', () => {
  it('enseña todas las ofertas abiertas con su salario, convenio e inscritos', async () => {
    const cards = await search(MARTA, {});
    expect(cards).toHaveLength(8);
    for (const card of cards) {
      expect(card.salary.minCents).toBeGreaterThan(0);
      expect(card.salary.agreement.length).toBeGreaterThan(2);
      expect(card.applicants).toBe(0);
    }
    // Las más recientes primero.
    expect(cards[0]!.title).toBe('Camarero o camarera de sala');
  });

  it('filtra por texto, sector, provincia, jornada, contrato y salario', async () => {
    const titles = async (query: Parameters<ReturnType<typeof trabajo>['jobs']['search']>[1]) =>
      (await search(MARTA, query)).map((card) => card.title);
    expect(await titles({ q: 'react' })).toEqual(['Desarrollador o desarrolladora móvil']);
    expect(await titles({ q: '100%' })).toEqual([]);
    // También por la empresa y la provincia, mezcladas con el puesto (R7-02).
    const [card] = await search(MARTA, { q: 'react' });
    expect(await titles({ q: `móvil ${card!.company.name}` })).toEqual([card!.title]);
    expect(await titles({ q: 'azafata barcelona' })).toEqual(['Azafato o azafata de congreso']);
    expect(await titles({ category: 'logistica' })).toEqual(['Mozo o moza de almacén']);
    expect(await titles({ province: 'remoto' })).toEqual(['Desarrollador o desarrolladora móvil']);
    expect(await titles({ schedule: 'horas' })).toHaveLength(2);
    expect(await titles({ contract: 'turno', province: 'barcelona' })).toEqual([
      'Azafato o azafata de congreso',
    ]);
    // El salario mínimo compara bandas anuales: los turnos por horas no entran.
    expect(await titles({ minSalaryCents: 4_000_000 })).toEqual([
      'Desarrollador o desarrolladora móvil',
      'Diseñador o diseñadora de producto',
    ]);
  });

  it('la página de empresa enseña la insignia, el tiempo de respuesta y sus ofertas (TRA-20, TRA-22)', async () => {
    const { company } = await job('Azafato o azafata de congreso');
    const page = await trabajo().jobs.company(MARTA, company.id);
    expect(page).toMatchObject({ name: 'Fira Events', verified: true, responseHours: 3 });
    expect(page.jobs).toHaveLength(1);
    const clinic = (await job('Auxiliar administrativo de recepción')).company;
    expect(clinic).toMatchObject({ verified: false, responseHours: null });
  });
});

describe('Ofertas recomendadas (TRA-07)', () => {
  it('sin perfil enseña las más recientes', async () => {
    const { jobs, needsProfile } = await trabajo().jobs.recommended(MARTA);
    expect(jobs).toHaveLength(8);
    expect(jobs[0]!.title).toBe('Camarero o camarera de sala');
    expect(needsProfile).toBe(true);
  });

  it('el oficio cuenta aunque no haya habilidades, y estar cerca no basta', async () => {
    const titles = async (change: Parameters<typeof profile>[0]) => {
      await trabajo().profiles.save(MARTA, profile({ skills: [], experience: [], ...change }));
      const { jobs, noMatch } = await trabajo().jobs.recommended(MARTA);
      return noMatch ? 'nada' : jobs.map((card) => card.title);
    };
    expect(await titles({ headline: 'Administrativa con experiencia' })).toEqual([
      'Auxiliar administrativo de recepción',
    ]);
    expect(await titles({ headline: 'Enfermera de urgencias', province: 'lleida' })).toBe('nada');
    // Lo que sabes hacer pesa más que la provincia; con signos o mayúsculas es lo mismo.
    expect(
      (
        await titles({
          headline: 'Administrativa',
          province: 'lleida',
          skills: ['Figma.', 'ACCESIBILIDAD'],
        })
      )[0],
    ).toBe('Diseñador o diseñadora de producto');
  });

  it('con perfil manda lo que sabes hacer y dónde vives, y no repite las ya solicitadas', async () => {
    await trabajo().profiles.save(
      MARTA,
      profile({ skills: ['figma', 'accesibilidad'], province: 'barcelona' }),
    );
    const { jobs } = await trabajo().jobs.recommended(MARTA);
    const [first] = jobs;
    expect(first!.title).toBe('Diseñador o diseñadora de producto');
    const { id } = await job('Diseñador o diseñadora de producto');
    await trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [] });
    const next = (await trabajo().jobs.recommended(MARTA)).jobs;
    expect(next.map((card) => card.title)).not.toContain('Diseñador o diseñadora de producto');
    // Haberse inscrito en tecnología sube el resto del sector.
    expect(next.map((card) => card.title)).toContain('Desarrollador o desarrolladora móvil');
  });

  it('no recomienda a nadie las ofertas de su propia empresa', async () => {
    const company = await laiaCompany();
    await trabajo().jobs.publish(LAIA, company.id, offer({ title: 'Oferta de casa' }));
    const titles = async (viewer: string) =>
      (await trabajo().jobs.recommended(viewer)).jobs.map((card) => card.title);
    expect(await titles(MARTA)).toContain('Oferta de casa');
    expect(await titles(LAIA)).not.toContain('Oferta de casa');
  });

  it('quien gestiona la empresa no se inscribe en su propia oferta (AUD-90)', async () => {
    const company = await laiaCompany();
    const { id } = await trabajo().jobs.publish(LAIA, company.id, offer({ title: 'De casa' }));
    await expect(
      trabajo().applications.apply(LAIA, id, { coverLetter: '', answers: [] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('Candidaturas (TRA-10, TRA-12, TRA-15)', () => {
  it('no deja inscribirse sin perfil profesional', async () => {
    const { id, answers } = await answersFor('Camarero o camarera de sala', ['Sí', 'El lunes']);
    await expect(
      trabajo().applications.apply(MARTA, id, { coverLetter: '', answers }),
    ).rejects.toMatchObject({ code: 'PROFILE_REQUIRED' });
  });

  it('exige contestar todas las preguntas, y una de las opciones cuando las hay', async () => {
    await trabajo().profiles.save(MARTA, profile());
    const { id, answers } = await answersFor('Camarero o camarera de sala', ['Quizá', 'El lunes']);
    const apply = (list: typeof answers) =>
      trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: list });
    await expect(apply(answers)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(apply(answers.slice(1))).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(apply([])).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('inscribe una sola vez, cuenta los inscritos y enseña el estado', async () => {
    await trabajo().profiles.save(MARTA, profile());
    const { id, answers } = await answersFor('Camarero o camarera de sala', ['Sí', 'El lunes']);
    const first = await trabajo().applications.apply(MARTA, id, { coverLetter: 'Hola', answers });
    const again = await trabajo().applications.apply(MARTA, id, { coverLetter: 'Otra', answers });
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ status: 'enviada', job: { applicants: 1, applied: 'enviada' } });
    expect((await trabajo().applications.list(MARTA)).applications).toHaveLength(1);
    expect((await trabajo().applications.list(LAIA)).applications).toEqual([]);
    // Otra persona ve el contador, no mi candidatura.
    expect(await job('Camarero o camarera de sala', LAIA)).toMatchObject({
      applicants: 1,
      applied: null,
    });
  });

  it('retirarla la borra, y la de otra persona no se toca', async () => {
    await trabajo().profiles.save(MARTA, profile());
    const { id } = await job('Mozo o moza de almacén');
    const sent = await trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [] });
    await expect(trabajo().applications.withdraw(LAIA, sent.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await trabajo().applications.list(MARTA)).applications).toHaveLength(1);
    await trabajo().applications.withdraw(MARTA, sent.id);
    expect((await trabajo().applications.list(MARTA)).applications).toEqual([]);
  });
});

describe('Empresa: publicar y seleccionar (TRA-16, TRA-33, EMP-01, EMP-08)', () => {
  it('crear empresa pide perfil y deja a quien la crea como propietario, sin insignia', async () => {
    await expect(
      trabajo().companies.create(POL, {
        name: 'Sin perfil',
        sector: 'comercio',
        city: 'Lleida',
        description: '',
      }),
    ).rejects.toMatchObject({ code: 'PROFILE_REQUIRED' });
    const company = await laiaCompany();
    expect(company).toMatchObject({ role: 'propietario', verified: false, responseHours: null });
    expect(await trabajo().companies.mine(LAIA)).toHaveLength(1);
    expect(await trabajo().companies.mine(MARTA)).toEqual([]);
  });

  it('el contrato no admite ofertas sin salario, sin convenio o con la banda al revés', () => {
    const invalid = (salary: object) =>
      JobCreateSchema.safeParse({ ...offer(), salary: { ...offer().salary, ...salary } }).success;
    expect(JobCreateSchema.safeParse(offer()).success).toBe(true);
    expect(invalid({ minCents: 0 })).toBe(false);
    expect(invalid({ agreement: '' })).toBe(false);
    expect(invalid({ maxCents: 1_000_000 })).toBe(false);
    const { salary: _salary, ...withoutSalary } = offer();
    expect(JobCreateSchema.safeParse(withoutSalary).success).toBe(false);
  });

  it('solo quien gestiona la empresa publica, y la oferta sale en la búsqueda', async () => {
    const company = await laiaCompany();
    await expect(trabajo().jobs.publish(MARTA, company.id, offer())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const published = await trabajo().jobs.publish(LAIA, company.id, offer());
    expect(published.questions[0]!.id).toBeTruthy();
    expect((await search(MARTA, { q: 'ayudante' }))[0]).toMatchObject({
      title: 'Ayudante de cocina',
      company: { name: 'Taverna Laia', verified: false },
    });
    expect((await trabajo().jobs.ofCompany(LAIA, company.id)).jobs).toHaveLength(1);
    await expect(trabajo().jobs.ofCompany(MARTA, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('rechaza al publicar las ofertas que piden dinero o datos bancarios (TRA-36)', async () => {
    const company = await laiaCompany();
    const publish = (description: string) =>
      trabajo().jobs.publish(LAIA, company.id, offer({ description }));
    await expect(
      publish('Antes de empezar pagas 40 € por el curso de formación obligatorio.'),
    ).rejects.toMatchObject({ code: 'CONTENT_REJECTED' });
    await expect(
      publish('Envía tu IBAN y la foto del DNI para reservar la plaza.'),
    ).rejects.toMatchObject({ code: 'CONTENT_REJECTED' });
    expect(looksFraudulent('Gana 300 € al día desde casa')).toBe(true);
    expect(looksFraudulent('Se paga al acabar el turno. Formación a cargo de la empresa.')).toBe(
      false,
    );
  });

  it('la empresa ve a los candidatos con su perfil y respuestas, y mueve su estado', async () => {
    const company = await laiaCompany();
    const published = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().profiles.save(MARTA, profile());
    const sent = await trabajo().applications.apply(MARTA, published.id, {
      coverLetter: 'Me encantaría.',
      answers: [{ questionId: published.questions[0]!.id, answer: 'Sí' }],
    });
    await expect(trabajo().applications.applicants(MARTA, published.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // A quien gestiona le llega cuántas esperan, sin decir de quién son.
    expect(await trabajo().center.notices!({ accountId: LAIA, sessionId: 's' })).toMatchObject([
      { kind: 'trabajo.applicants', ref: published.id, others: 0, actors: [] },
    ]);
    later(5 * HOUR);
    const [applicant] = (await trabajo().applications.applicants(LAIA, published.id)).applicants;
    expect(applicant).toMatchObject({
      status: 'vista',
      // A quien aún no se ha seleccionado no se le puede escribir (TRA-14).
      chatWith: null,
      coverLetter: 'Me encantaría.',
      profile: { name: 'Marta Vila' },
      answers: [{ question: '¿Tienes carné de manipulador?', answer: 'Sí' }],
    });
    // Abrir la lista no es contestar: el tiempo de respuesta sigue sin datos.
    expect((await trabajo().companies.mine(LAIA))[0]!.responseHours).toBeNull();
    expect((await trabajo().applications.list(MARTA)).applications[0]!.status).toBe('vista');

    await expect(
      trabajo().applications.setStatus(MARTA, sent.id, 'finalista'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    expect((await trabajo().applications.list(MARTA)).applications[0]!.status).toBe('finalista');
    // El cambio de estado sale como aviso en el centro, solo a quien se inscribió.
    expect(await trabajo().center.notices!({ accountId: MARTA, sessionId: 's' })).toMatchObject([
      { kind: 'trabajo.status', ref: published.id, detail: 'finalista' },
    ]);
    expect(await trabajo().center.notices!({ accountId: LAIA, sessionId: 's' })).toEqual([]);
    expect(
      (await trabajo().applications.applicants(LAIA, published.id)).applicants[0]!.chatWith,
    ).toBe(MARTA);
    await trabajo().applications.setStatus(LAIA, sent.id, 'descartada');
    await expect(
      trabajo().applications.setStatus(LAIA, sent.id, 'en-proceso'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('cerrar la oferta la saca de la búsqueda y no admite más candidaturas', async () => {
    const company = await laiaCompany();
    const published = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    await expect(trabajo().jobs.close(MARTA, published.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await trabajo().jobs.close(LAIA, published.id);
    await trabajo().jobs.close(LAIA, published.id);
    expect(await search(MARTA, { q: 'ayudante' })).toEqual([]);
    await trabajo().profiles.save(MARTA, profile());
    await expect(
      trabajo().applications.apply(MARTA, published.id, { coverLetter: '', answers: [] }),
    ).rejects.toMatchObject({ code: 'JOB_CLOSED' });
  });

  it('el registro de actividad dice quién hizo qué, solo a quien gestiona', async () => {
    const company = await laiaCompany();
    const published = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().jobs.close(LAIA, published.id);
    const log = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(log.map((entry) => entry.action)).toEqual([
      'oferta-cerrada',
      'oferta-publicada',
      'empresa-creada',
    ]);
    expect(log[0]).toMatchObject({ actorName: 'Laia Soler', subject: 'Ayudante de cocina' });
    await expect(trabajo().companies.activity(MARTA, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('una invitación no da avisos de la empresa hasta aceptarla, ni los recibe quien no gestiona', async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    await trabajo().profiles.save(MARTA, profile({ name: 'Marta Soler' }));
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    identity.usernames.set('martasoler', MARTA);
    const kinds = async (accountId: string) =>
      (await trabajo().center.notices!({ accountId, sessionId: 's' })).map(({ kind }) => kind);
    await trabajo().applications.apply(POL, job.id, { coverLetter: '', answers: [] });
    await trabajo().companies.addMember(LAIA, company.id, {
      username: 'martasoler',
      role: 'gestor',
    });
    expect(await kinds(MARTA)).toEqual(['trabajo.invite']);
    await trabajo().companies.answerInvitation(MARTA, company.id, true);
    expect(await kinds(MARTA)).toEqual(['trabajo.applicants']);
    await trabajo().companies.removeMember(LAIA, company.id, MARTA);
    await trabajo().companies.addMember(LAIA, company.id, {
      username: 'martasoler',
      role: 'empleado',
    });
    await trabajo().companies.answerInvitation(MARTA, company.id, true);
    expect(await kinds(MARTA)).toEqual([]);
  });

  it('el propietario suma y quita gente del equipo, y un gestor publica (EMP-01)', async () => {
    const company = await laiaCompany();
    identity.usernames.set('martasoler', MARTA);
    const add = () =>
      trabajo().companies.addMember(LAIA, company.id, { username: 'martasoler', role: 'gestor' });
    await expect(
      trabajo().companies.addMember(LAIA, company.id, { username: 'nadie', role: 'gestor' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Sin perfil en Trabajo se la invita igual, sin decirlo: se le pide al aceptar (TRB-7A-7).
    await add();
    await expect(
      trabajo().companies.answerInvitation(MARTA, company.id, true),
    ).rejects.toMatchObject({ code: 'PROFILE_REQUIRED' });
    await trabajo().profiles.save(MARTA, profile({ name: 'Marta Soler' }));
    // Otra vez igual es un reintento; con otro rol, no.
    await add();
    await expect(
      trabajo().companies.addMember(LAIA, company.id, { username: 'martasoler', role: 'empleado' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Hasta que acepta, la invitación no da acceso: para Marta la empresa no existe (SEG-36).
    expect(await trabajo().companies.mine(MARTA)).toEqual([]);
    await expect(trabajo().companies.team(MARTA, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await trabajo().companies.team(LAIA, company.id))[1]).toMatchObject({
      accountId: MARTA,
      pending: true,
    });
    expect(await trabajo().companies.invitations(MARTA)).toMatchObject([
      { id: company.id, role: 'gestor' },
    ]);
    const invited = () => trabajo().center.notices!({ accountId: MARTA, sessionId: 's' });
    expect(await invited()).toMatchObject([{ kind: 'trabajo.invite', ref: company.id }]);
    // Rechazarla la borra; invitada de nuevo, acepta y entra con el rol ofrecido.
    await trabajo().companies.answerInvitation(MARTA, company.id, false);
    expect(await trabajo().companies.invitations(MARTA)).toEqual([]);
    expect(await invited()).toEqual([]);
    // No se insiste: en un mes no se le puede volver a invitar.
    await expect(add()).rejects.toMatchObject({ code: 'CONFLICT' });
    later(31 * DAY);
    await add();
    await trabajo().companies.answerInvitation(MARTA, company.id, true);
    expect(await trabajo().companies.team(MARTA, company.id)).toEqual([
      { accountId: LAIA, name: 'Laia Soler', role: 'propietario' },
      { accountId: MARTA, name: 'Marta Soler', role: 'gestor' },
    ]);
    // Quien gestiona publica, pero no toca el equipo ni puede echar a la propietaria.
    await trabajo().jobs.publish(MARTA, company.id, offer());
    await expect(trabajo().companies.removeMember(MARTA, company.id, LAIA)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(trabajo().companies.removeMember(LAIA, company.id, LAIA)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await trabajo().companies.removeMember(LAIA, company.id, MARTA);
    const outsider = await trabajo()
      .companies.team(MARTA, company.id)
      .catch((error: { code: string }) => error.code);
    expect(outsider).toBe('NOT_FOUND');
    const actions = (await trabajo().companies.activity(LAIA, company.id)).activity.map(
      (e) => e.action,
    );
    expect(actions.slice(0, 3)).toEqual(['miembro-quitado', 'oferta-publicada', 'miembro-anadido']);
  });
});

describe('Alertas de empleo (TRA-13)', () => {
  it('la misma búsqueda guardada dos veces es una sola alerta', async () => {
    const first = await trabajo().alerts.add(MARTA, { category: 'hosteleria', province: 'lleida' });
    const again = await trabajo().alerts.add(MARTA, { province: 'lleida', category: 'hosteleria' });
    expect(again.id).toBe(first.id);
    await trabajo().alerts.add(MARTA, { province: 'lleida' });
    await trabajo().alerts.add(LAIA, { category: 'hosteleria', province: 'lleida' });
    expect(await trabajo().alerts.list(MARTA)).toHaveLength(2);
  });

  it('cuenta las ofertas nuevas de la búsqueda y se pone a cero al abrirla', async () => {
    const alert = await trabajo().alerts.add(MARTA, { category: 'hosteleria', province: 'lleida' });
    expect(alert.fresh).toBe(0);
    const company = await laiaCompany();
    later(HOUR);
    await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().jobs.publish(LAIA, company.id, offer({ category: 'comercio' }));
    expect((await trabajo().alerts.list(MARTA))[0]!.fresh).toBe(1);
    later(HOUR);
    const cards = (await trabajo().alerts.open(MARTA, alert.id)).jobs;
    expect(cards.map((card) => card.title)).toContain('Ayudante de cocina');
    expect((await trabajo().alerts.list(MARTA))[0]!.fresh).toBe(0);
    await expect(trabajo().alerts.open(LAIA, alert.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await trabajo().alerts.remove(LAIA, alert.id);
    expect(await trabajo().alerts.list(MARTA)).toHaveLength(1);
    await trabajo().alerts.remove(MARTA, alert.id);
    expect(await trabajo().alerts.list(MARTA)).toEqual([]);
  });

  it('tiene un máximo de alertas por persona', async () => {
    for (let i = 0; i < 10; i += 1) await trabajo().alerts.add(MARTA, { q: `turno ${i}` });
    await expect(trabajo().alerts.add(MARTA, {})).rejects.toMatchObject({
      code: 'LIMIT_REACHED',
    });
  });
});

describe('Denuncias de ofertas (TRA-36)', () => {
  it('tres personas distintas retiran la oferta; la misma persona cuenta una vez', async () => {
    const { id } = await job('Auxiliar administrativo de recepción');
    await trabajo().moderation.report(MARTA, id, { reason: 'pide-dinero' });
    await trabajo().moderation.report(MARTA, id, { reason: 'falsa' });
    await trabajo().moderation.report(LAIA, id, { reason: 'pide-datos' });
    expect(await search(POL, { category: 'administracion' })).toHaveLength(1);
    await trabajo().moderation.report(POL, id, { reason: 'falsa' });
    expect(await search(POL, { category: 'administracion' })).toEqual([]);
    await expect(trabajo().jobs.get(POL, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('la da por buena una persona y las denuncias ya no la retiran solas (USO-04)', async () => {
    const { id } = await job('Auxiliar administrativo de recepción');
    const { moderation, jobs } = trabajo();
    for (const who of [MARTA, LAIA, POL]) await moderation.report(who, id, { reason: 'falsa' });
    expect(await moderation.evidence('oferta', id)).toMatchObject({
      text: expect.stringContaining('Auxiliar administrativo de recepción'),
    });
    await moderation.restore('oferta', id);
    await moderation.report(LAIA, id, { reason: 'falsa' });
    expect((await jobs.get(MARTA, id)).open).toBe(true);
    await moderation.remove('oferta', id);
    await expect(jobs.get(POL, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('responde de la oferta quien es propietario de la empresa; las de prueba, nadie', async () => {
    const { id } = await job('Auxiliar administrativo de recepción');
    expect(await trabajo().moderation.ownerOf('oferta', id)).toEqual({ accountId: null });
    expect(await trabajo().moderation.ownerOf('oferta', LAIA)).toBeNull();
  });
});

describe('Copia y baja de la cuenta (NUC-13, NUC-14)', () => {
  it('exporta perfil, candidaturas y alertas, y la baja lo borra todo', async () => {
    expect(await trabajo().exportAccount(MARTA)).toBeNull();
    await trabajo().profiles.save(MARTA, profile());
    const { id } = await job('Mozo o moza de almacén');
    await trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [] });
    await trabajo().alerts.add(MARTA, { q: 'sala' });
    await trabajo().letters.add(MARTA, { title: 'Sala', text: 'Me gusta el trato con la gente.' });
    const company = await laiaCompany();
    expect(await trabajo().exportAccount(MARTA)).toMatchObject({
      profile: [{ name: 'Marta Vila' }],
      applications: [{ job: 'Mozo o moza de almacén', company: 'Mercat Verd', status: 'enviada' }],
      alerts: [{ q: 'sala' }],
      coverLetters: [{ title: 'Sala', text: 'Me gusta el trato con la gente.' }],
    });
    await trabajo().purgeAccount(MARTA);
    expect(await trabajo().exportAccount(MARTA)).toBeNull();
    expect((await job('Mozo o moza de almacén', LAIA)).applicants).toBe(0);

    await trabajo().purgeAccount(LAIA);
    expect(await trabajo().companies.mine(LAIA)).toEqual([]);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await expect(trabajo().companies.activity(POL, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Turnos por día (TRA-24)', () => {
  it('un turno suelto lleva su día y se busca por él; en otra oferta el día se ignora', async () => {
    const company = await laiaCompany();
    const hourly = {
      minCents: 1100,
      maxCents: 1100,
      period: 'hora' as const,
      agreement: 'Hostelería',
    };
    const shift = await trabajo().jobs.publish(
      LAIA,
      company.id,
      offer({
        title: 'Barra del sábado',
        contract: 'turno',
        shiftDate: '2027-01-09',
        salary: hourly,
      }),
    );
    expect(shift.shiftDate).toBe('2027-01-09');
    const steady = await trabajo().jobs.publish(
      LAIA,
      company.id,
      offer({ title: 'Sala fija', shiftDate: '2027-01-09' }),
    );
    expect(steady.shiftDate).toBeNull();
    const found = await search(MARTA, { shiftDate: '2027-01-09' });
    expect(found.map((card) => card.title)).toEqual(['Barra del sábado']);
    expect(await search(MARTA, { shiftDate: '2027-01-10' })).toEqual([]);
  });
});

describe('Contrato, pago del turno y valoraciones (TRA-24, 26, 27, 28)', () => {
  it('solo se envía a finalistas, una vez, y un turno necesita sus horas', async () => {
    const { applicationId } = await finalist();
    const send = (who: string, input = OFFER) =>
      trabajo().contracts.offer(who, applicationId, input);
    await expect(send(LAIA)).rejects.toMatchObject({ code: 'CONFLICT' });
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    await expect(send(MARTA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(send(LAIA, { ...OFFER, hours: null as unknown as number })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const contract = await send(LAIA);
    expect(contract).toMatchObject({
      side: 'empresa',
      jobTitle: 'Refuerzo de barra',
      workerName: 'Marta Vila',
      payCents: 1100,
      totalCents: 5500,
      workerSignedAt: null,
      paidAt: null,
    });
    const waiting = async () =>
      (await trabajo().center.notices!({ accountId: MARTA, sessionId: '' })).filter(
        ({ kind }) => kind === 'trabajo.contract',
      );
    expect(await waiting()).toMatchObject([{ ref: contract.id }]);
    // Repetirlo igual devuelve el mismo, no envía otro.
    expect((await send(LAIA)).id).toBe(contract.id);
    await trabajo().contracts.sign(MARTA, contract.id);
    expect(await waiting()).toEqual([]);
    const [applicant] = (await trabajo().applications.applicants(LAIA, (await finalist2()).jobId))
      .applicants;
    expect(applicant).toMatchObject({ contracted: true, rating: null });
  });
  /** La oferta del contrato de Marta, para volver a mirar sus candidatos. */
  const finalist2 = async () => {
    const [contract] = (await trabajo().contracts.listMine(MARTA)).contracts;
    const jobs = (await trabajo().jobs.ofCompany(LAIA, contract!.companyId)).jobs;
    return { jobId: jobs.find((job) => job.title === contract!.jobTitle)!.id };
  };

  it('un contrato fijo no lleva horas ni total', async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    await trabajo().profiles.save(MARTA, profile());
    const sent = await trabajo().applications.apply(MARTA, job.id, {
      coverLetter: '',
      answers: [],
    });
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    await expect(trabajo().contracts.offer(LAIA, sent.id, OFFER)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const contract = await trabajo().contracts.offer(LAIA, sent.id, { ...OFFER, hours: null });
    expect(contract).toMatchObject({ period: 'anual', hours: null, totalCents: null });
    await trabajo().contracts.sign(MARTA, contract.id);
    // Sin turno no hay nada que pagar desde aquí.
    await expect(trabajo().contracts.pay(LAIA, contract.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('firma quien es contratado, y el turno se paga una sola vez con el importe del servidor', async () => {
    const { applicationId, company } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    const pay = (who: string) => trabajo().contracts.pay(who, id);
    // Sin firmar no se paga.
    await expect(pay(LAIA)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(trabajo().contracts.sign(LAIA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(trabajo().contracts.sign(POL, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const signed = await trabajo().contracts.sign(MARTA, id);
    expect(await trabajo().center.notices!({ accountId: LAIA, sessionId: 's' })).toContainEqual(
      expect.objectContaining({ kind: 'trabajo.signed', ref: company.id }),
    );
    later(HOUR);
    expect((await trabajo().contracts.sign(MARTA, id)).workerSignedAt).toBe(signed.workerSignedAt);

    await expect(pay(MARTA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Se paga desde el día del turno, no antes.
    await expect(pay(LAIA)).rejects.toMatchObject({ code: 'CONFLICT' });
    later(UNTIL_SHIFT);
    const done = await pay(LAIA);
    await pay(LAIA);
    expect(done.paidAt).toBeTruthy();
    expect(bank.paid).toEqual([
      expect.objectContaining({ payerId: LAIA, to: MARTA, amountCents: 5500, idempotencyKey: id }),
    ]);
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]).toMatchObject({
      side: 'trabajador',
      totalCents: 5500,
    });
    expect((await trabajo().contracts.ofCompany(LAIA, company.id)).contracts).toHaveLength(1);
    await expect(trabajo().contracts.ofCompany(MARTA, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const log = (await trabajo().companies.activity(LAIA, company.id)).activity;
    expect(log.slice(0, 3).map((entry) => entry.action)).toEqual([
      'turno-pagado',
      'contrato-firmado',
      'contrato-enviado',
    ]);
    // Si Marta entra en el equipo, su propio contrato no le sale por el lado de la empresa.
    identity.usernames.set('martasoler', MARTA);
    await trabajo().companies.addMember(LAIA, company.id, {
      username: 'martasoler',
      role: 'gestor',
    });
    await trabajo().companies.answerInvitation(MARTA, company.id, true);
    expect((await trabajo().contracts.ofCompany(MARTA, company.id)).contracts).toEqual([]);
    const told = await trabajo().center.notices!({ accountId: MARTA, sessionId: 's' });
    expect(told.map(({ kind }) => kind)).not.toContain('trabajo.signed');
    expect((await trabajo().contracts.ofCompany(LAIA, company.id)).contracts).toHaveLength(1);
    // Firmado el contrato, la candidatura consta como contratación y ya no se retira.
    const [application] = (await trabajo().applications.list(MARTA)).applications;
    expect(application).toMatchObject({ hired: true });
    await expect(trabajo().applications.withdraw(MARTA, application!.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('la empresa de una cuenta borrada pasa al equipo o cierra sus ofertas (EST-59)', async () => {
    const company = await laiaCompany();
    const job = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    identity.usernames.set('martasoler', MARTA);
    identity.usernames.set('pol', POL);
    await trabajo().profiles.save(MARTA, profile({ name: 'Marta Soler' }));
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await trabajo().companies.addMember(LAIA, company.id, {
      username: 'martasoler',
      role: 'gestor',
    });
    await trabajo().companies.answerInvitation(MARTA, company.id, true);
    await trabajo().purgeAccount(LAIA);
    expect(await trabajo().companies.role(MARTA, company.id)).toBe('propietario');
    expect((await trabajo().jobs.get(MARTA, job.id)).open).toBe(true);
    // La actividad de la empresa sigue, sin el nombre de quien se ha ido.
    await trabajo().companies.addMember(MARTA, company.id, {
      username: 'pol',
      role: 'gestor',
    });
    await trabajo().companies.answerInvitation(POL, company.id, true);
    const named = async () =>
      (await trabajo().companies.activity(MARTA, company.id)).activity.find(
        (e) => e.action === 'miembro-anadido',
      )?.subject;
    expect(await named()).toBe('Pol');
    await trabajo().purgeAccount(POL);
    expect(await named()).toBe('');
    // Sin nadie más en el equipo, la empresa y sus ofertas dejan de verse.
    await trabajo().purgeAccount(MARTA);
    await expect(trabajo().jobs.get(POL, job.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('dos pagos a la vez o un reintento mueven el dinero una sola vez (EST-58)', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    await trabajo().contracts.sign(MARTA, id);
    later(UNTIL_SHIFT);
    const pay = () => trabajo().contracts.pay(LAIA, id);
    // Si la Cartera falla, el turno queda sin pagar y el reintento repite la misma operación.
    bank.down = true;
    await expect(pay()).rejects.toBeTruthy();
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]!.paidAt).toBeNull();
    bank.down = false;
    const both = await Promise.all([pay(), pay()]);
    expect(bank.paid).toHaveLength(1);
    expect(both.every((contract) => contract.paidAt)).toBe(true);
  });

  it('la analítica de la empresa suma ofertas, candidaturas, contratos y lo pagado, solo para quien la gestiona', async () => {
    const { applicationId, company } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    const stats = () => trabajo().stats.ofCompany(LAIA, company.id);
    await expect(trabajo().stats.ofCompany(MARTA, company.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await stats()).toMatchObject({ openJobs: 1, applications: 1, contractsSigned: 0 });
    await trabajo().contracts.sign(MARTA, id);
    later(UNTIL_SHIFT);
    await trabajo().contracts.pay(LAIA, id);
    expect(await stats()).toEqual({
      openJobs: 1,
      applications: 1,
      contractsSigned: 1,
      paidCents: 5500,
      rating: null,
    });
  });

  it('cada parte valora una vez, con el contrato firmado, y la media se enseña a la otra', async () => {
    const { applicationId, company, job } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'finalista');
    const { id } = await trabajo().contracts.offer(LAIA, applicationId, OFFER);
    const rate = (who: string, stars: number) => trabajo().contracts.rate(who, id, { stars });
    await expect(rate(MARTA, 5)).rejects.toMatchObject({ code: 'CONFLICT' });
    await trabajo().contracts.sign(MARTA, id);
    await expect(rate(MARTA, 5)).rejects.toMatchObject({ code: 'CONFLICT' });
    later(UNTIL_SHIFT);
    await expect(rate(POL, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await rate(MARTA, 4)).myRating).toBe(4);
    await expect(rate(MARTA, 1)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await rate(LAIA, 5)).myRating).toBe(5);

    expect((await trabajo().jobs.company(POL, company.id)).rating).toEqual({
      average: 4,
      count: 1,
    });
    const [applicant] = (await trabajo().applications.applicants(LAIA, job.id)).applicants;
    expect(applicant!.rating).toEqual({ average: 5, count: 1 });
    expect((await trabajo().exportAccount(MARTA))?.contracts).toHaveLength(1);
  });
});

describe('Empleo en restaurantes (TRA-29)', () => {
  const PLACE = '01900000-0000-7000-8000-0000000000aa';

  it('solo el propietario enlaza la empresa; sus ofertas abiertas salen por restaurante', async () => {
    const company = await laiaCompany();
    await trabajo().jobs.publish(LAIA, company.id, offer({ title: 'Jefe de sala' }));
    expect(await trabajo().jobs.ofRestaurant(MARTA, PLACE)).toEqual([]);
    await expect(trabajo().companies.setRestaurant(MARTA, company.id, PLACE)).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    await trabajo().companies.setRestaurant(LAIA, company.id, PLACE);
    expect((await trabajo().companies.mine(LAIA))[0]!.restaurantId).toBe(PLACE);
    const [open] = await trabajo().jobs.ofRestaurant(MARTA, PLACE);
    expect(open).toMatchObject({ title: 'Jefe de sala', open: true });
    await trabajo().jobs.close(LAIA, open!.id);
    expect(await trabajo().jobs.ofRestaurant(MARTA, PLACE)).toEqual([]);
    await trabajo().companies.setRestaurant(LAIA, company.id, null);
    expect((await trabajo().companies.mine(LAIA))[0]!.restaurantId).toBeNull();
  });

  it('la empresa de prueba se enlaza con su restaurante de prueba, y una empresa real con ese nombre no', async () => {
    const real = await laiaCompany();
    // Con ese nombre no se deja crear: aquí se fuerza, como si viniera de antes.
    await env.client.query(`update trabajo.companies set name = 'Can Segre' where id = $1`, [
      real.id,
    ]);
    await trabajo().linkDemoVenue('Can Segre', PLACE);
    expect(await trabajo().jobs.ofRestaurant(MARTA, PLACE)).toHaveLength(2);
    expect((await trabajo().companies.mine(LAIA))[0]).toMatchObject({
      id: real.id,
      restaurantId: null,
    });
  });
});

describe('CV en PDF y cartas de presentación (TRA-02)', () => {
  const pdfText = (base64: string) => Buffer.from(base64, 'base64').toString('latin1');

  it('monta un PDF con lo que hay en el perfil y nada más', async () => {
    await expect(trabajo().cv(MARTA, 'es')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await trabajo().profiles.save(
      MARTA,
      profile({ name: 'Marta Vila', about: 'Diez años en sala.' }),
    );
    const cv = await trabajo().cv(MARTA, 'es');
    expect(cv.fileName).toBe('cv-marta-vila.pdf');
    const text = pdfText(cv.base64);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('(Marta Vila)');
    expect(text).toContain('(Experiencia)');
    // Las tildes van en octal de WinAnsi: «ñ» es 361.
    expect(text).toContain('(Diez a\\361os en sala.)');
    expect(pdfText((await trabajo().cv(MARTA, 'en')).base64)).toContain('(Experience)');
  });

  it('la tabla de referencias apunta al inicio de cada objeto', async () => {
    await trabajo().profiles.save(MARTA, profile({ about: 'palabra '.repeat(70).trim() }));
    const text = pdfText((await trabajo().cv(MARTA, 'ca')).base64);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
    offsets.forEach((offset, i) =>
      expect(text.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true),
    );
  });

  it('un perfil largo pasa a una segunda página', async () => {
    const experience = Array.from({ length: 10 }, (_, i) => ({
      role: `Puesto ${i}`,
      company: 'Empresa de prueba',
      fromYear: 2010 + i,
      toYear: null,
    }));
    await trabajo().profiles.save(
      MARTA,
      profile({
        experience,
        education: experience.map(({ role, company, ...years }) => ({
          title: role,
          school: company,
          ...years,
        })),
        about: 'Texto largo de prueba. '.repeat(26).trim(),
      }),
    );
    const text = pdfText((await trabajo().cv(MARTA, 'es')).base64);
    expect(text).toContain('/Count 2');
  });

  it('guarda hasta cinco cartas por persona y solo las ve y borra su dueña', async () => {
    const first = await trabajo().letters.add(MARTA, { title: 'Sala', text: 'Hola.' });
    for (let i = 0; i < 4; i += 1) {
      await trabajo().letters.add(MARTA, { title: `Carta ${i}`, text: 'Texto.' });
    }
    await expect(
      trabajo().letters.add(MARTA, { title: 'Otra', text: 'Texto.' }),
    ).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    expect(await trabajo().letters.list(LAIA)).toEqual([]);
    await expect(trabajo().letters.remove(LAIA, first.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await trabajo().letters.list(MARTA)).toHaveLength(5);
    await trabajo().letters.remove(MARTA, first.id);
    expect((await trabajo().letters.list(MARTA)).map((l) => l.title)).not.toContain('Sala');
  });
});

describe('Acceso seguro de empresa (EMP-09)', () => {
  it('sin passkey no se crea ni se gestiona una empresa', async () => {
    const company = await laiaCompany();
    identity.withoutPasskey.add(LAIA);
    await expect(trabajo().jobs.publish(LAIA, company.id, offer())).rejects.toMatchObject({
      code: 'PASSKEY_REQUIRED',
    });
    await expect(
      trabajo().companies.create(LAIA, {
        name: 'Otra empresa',
        city: 'Girona',
        description: '',
        sector: 'hosteleria',
      }),
    ).rejects.toMatchObject({ code: 'PASSKEY_REQUIRED' });
    // Ver sus empresas sí puede: así la app le explica qué falta.
    expect(await trabajo().companies.mine(LAIA)).toHaveLength(1);
    identity.withoutPasskey.delete(LAIA);
    await expect(trabajo().jobs.publish(LAIA, company.id, offer())).resolves.toBeTruthy();
  });
});
