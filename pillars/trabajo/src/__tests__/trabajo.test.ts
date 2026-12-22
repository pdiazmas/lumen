import { JobCreateSchema, type JobCreate, type WorkProfileInput } from '@lumen/contracts';
import { looksFraudulent } from '../fraud';
import { createTestTrabajo, fakeIdentity } from '../testing';

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const POL = '01900000-0000-7000-8000-000000000003';
const HOUR = 3_600_000;

let env: Awaited<ReturnType<typeof createTestTrabajo>>;
let identity: ReturnType<typeof fakeIdentity>;
const trabajo = () => env.trabajo;
const later = (ms: number) => {
  env.clock.offsetMs += ms;
};

const profile = (change: Partial<WorkProfileInput> = {}): WorkProfileInput => ({
  name: 'Marta Vila',
  headline: 'Camarera con cinco años de sala',
  about: '',
  province: 'lleida',
  experience: [{ role: 'Camarera', company: 'Bar Central', fromYear: 2021, toYear: null }],
  education: [],
  skills: ['sala', 'catalán', 'sala'],
  languages: [{ name: 'Catalán', level: 'nativo' }],
  availability: 'inmediata',
  openToWork: true,
  ...change,
});

const offer = (change: Partial<JobCreate> = {}): JobCreate => ({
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
  questions: [{ text: '¿Tienes carné de manipulador?', options: ['Sí', 'No'] }],
  ...change,
});

const job = async (title: string, viewer = MARTA) => {
  const cards = await trabajo().jobs.search(viewer, {});
  return trabajo().jobs.get(viewer, cards.find((card) => card.title === title)!.id);
};
const answersFor = async (title: string, answers: string[]) => {
  const { id, questions } = await job(title);
  return { id, answers: questions.map((q, i) => ({ questionId: q.id, answer: answers[i]! })) };
};
/** Laia crea su empresa: hace falta su perfil profesional. */
const laiaCompany = async () => {
  await trabajo().profiles.save(LAIA, profile({ name: 'Laia Soler' }));
  return trabajo().companies.create(LAIA, {
    name: 'Taverna Laia',
    sector: 'hosteleria',
    city: 'Lleida',
    description: 'Tapas y vermut.',
  });
};

beforeEach(async () => {
  identity = fakeIdentity();
  env = await createTestTrabajo(identity);
});
afterEach(() => env.close());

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

describe('Búsqueda de ofertas (TRA-05, TRA-11, TRA-33)', () => {
  it('enseña todas las ofertas abiertas con su salario, convenio e inscritos', async () => {
    const cards = await trabajo().jobs.search(MARTA, {});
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
      (await trabajo().jobs.search(MARTA, query)).map((card) => card.title);
    expect(await titles({ q: 'react' })).toEqual(['Desarrollador o desarrolladora móvil']);
    expect(await titles({ q: '100%' })).toEqual([]);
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
    const cards = await trabajo().jobs.recommended(MARTA);
    expect(cards).toHaveLength(8);
    expect(cards[0]!.title).toBe('Camarero o camarera de sala');
  });

  it('con perfil manda lo que sabes hacer y dónde vives, y no repite las ya solicitadas', async () => {
    await trabajo().profiles.save(
      MARTA,
      profile({ skills: ['figma', 'accesibilidad'], province: 'barcelona' }),
    );
    const [first, second] = await trabajo().jobs.recommended(MARTA);
    expect(first!.title).toBe('Diseñador o diseñadora de producto');
    expect(second!.title).toBe('Azafato o azafata de congreso');
    const { id } = await job('Diseñador o diseñadora de producto');
    await trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [] });
    const next = await trabajo().jobs.recommended(MARTA);
    expect(next.map((card) => card.title)).not.toContain('Diseñador o diseñadora de producto');
    // Haberse inscrito en tecnología sube el resto del sector.
    expect(next[0]!.title).toBe('Desarrollador o desarrolladora móvil');
  });
});

describe('Candidaturas (TRA-10, TRA-12, TRA-15)', () => {
  it('no deja inscribirse sin perfil profesional', async () => {
    const { id, answers } = await answersFor('Camarero o camarera de sala', ['Sí', 'El lunes']);
    await expect(
      trabajo().applications.apply(MARTA, id, { coverLetter: '', answers }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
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
    expect(await trabajo().applications.list(MARTA)).toHaveLength(1);
    expect(await trabajo().applications.list(LAIA)).toEqual([]);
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
    await trabajo().applications.withdraw(LAIA, sent.id);
    expect(await trabajo().applications.list(MARTA)).toHaveLength(1);
    await trabajo().applications.withdraw(MARTA, sent.id);
    expect(await trabajo().applications.list(MARTA)).toEqual([]);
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
    ).rejects.toMatchObject({ code: 'CONFLICT' });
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
      code: 'FORBIDDEN',
    });
    const published = await trabajo().jobs.publish(LAIA, company.id, offer());
    expect(published.questions[0]!.id).toBeTruthy();
    expect((await trabajo().jobs.search(MARTA, { q: 'ayudante' }))[0]).toMatchObject({
      title: 'Ayudante de cocina',
      company: { name: 'Taverna Laia', verified: false },
    });
    expect(await trabajo().jobs.ofCompany(LAIA, company.id)).toHaveLength(1);
    await expect(trabajo().jobs.ofCompany(MARTA, company.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('rechaza al publicar las ofertas que piden dinero o datos bancarios (TRA-36)', async () => {
    const company = await laiaCompany();
    const publish = (description: string) =>
      trabajo().jobs.publish(LAIA, company.id, offer({ description }));
    await expect(
      publish('Antes de empezar pagas 40 € por el curso de formación obligatorio.'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      publish('Envía tu IBAN y la foto del DNI para reservar la plaza.'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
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
      code: 'FORBIDDEN',
    });
    later(5 * HOUR);
    const [applicant] = await trabajo().applications.applicants(LAIA, published.id);
    expect(applicant).toMatchObject({
      status: 'vista',
      coverLetter: 'Me encantaría.',
      profile: { name: 'Marta Vila' },
      answers: [{ question: '¿Tienes carné de manipulador?', answer: 'Sí' }],
    });
    // Abrir la lista ya cuenta como respuesta: cinco horas.
    expect((await trabajo().companies.mine(LAIA))[0]!.responseHours).toBe(5);
    expect((await trabajo().applications.list(MARTA))[0]!.status).toBe('vista');

    await expect(
      trabajo().applications.setStatus(MARTA, sent.id, 'finalista'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await trabajo().applications.setStatus(LAIA, sent.id, 'finalista');
    expect((await trabajo().applications.list(MARTA))[0]!.status).toBe('finalista');
    await trabajo().applications.setStatus(LAIA, sent.id, 'descartada');
    await expect(
      trabajo().applications.setStatus(LAIA, sent.id, 'en-proceso'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('cerrar la oferta la saca de la búsqueda y no admite más candidaturas', async () => {
    const company = await laiaCompany();
    const published = await trabajo().jobs.publish(LAIA, company.id, offer({ questions: [] }));
    await expect(trabajo().jobs.close(MARTA, published.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await trabajo().jobs.close(LAIA, published.id);
    await trabajo().jobs.close(LAIA, published.id);
    expect(await trabajo().jobs.search(MARTA, { q: 'ayudante' })).toEqual([]);
    await trabajo().profiles.save(MARTA, profile());
    await expect(
      trabajo().applications.apply(MARTA, published.id, { coverLetter: '', answers: [] }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('el registro de actividad dice quién hizo qué, solo a quien gestiona', async () => {
    const company = await laiaCompany();
    const published = await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().jobs.close(LAIA, published.id);
    const log = await trabajo().companies.activity(LAIA, company.id);
    expect(log.map((entry) => entry.action)).toEqual([
      'oferta-cerrada',
      'oferta-publicada',
      'empresa-creada',
    ]);
    expect(log[0]).toMatchObject({ actorName: 'Laia Soler', subject: 'Ayudante de cocina' });
    await expect(trabajo().companies.activity(MARTA, company.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

describe('Alertas de empleo (TRA-13)', () => {
  it('cuenta las ofertas nuevas de la búsqueda y se pone a cero al abrirla', async () => {
    const alert = await trabajo().alerts.add(MARTA, { category: 'hosteleria', province: 'lleida' });
    expect(alert.fresh).toBe(0);
    const company = await laiaCompany();
    later(HOUR);
    await trabajo().jobs.publish(LAIA, company.id, offer());
    await trabajo().jobs.publish(LAIA, company.id, offer({ category: 'comercio' }));
    expect((await trabajo().alerts.list(MARTA))[0]!.fresh).toBe(1);
    later(HOUR);
    const cards = await trabajo().alerts.open(MARTA, alert.id);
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
    await expect(trabajo().alerts.add(MARTA, {})).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('Denuncias de ofertas (TRA-36)', () => {
  it('tres personas distintas retiran la oferta; la misma persona cuenta una vez', async () => {
    const { id } = await job('Auxiliar administrativo de recepción');
    await trabajo().jobs.report(MARTA, id, { reason: 'pide-dinero' });
    await trabajo().jobs.report(MARTA, id, { reason: 'falsa' });
    await trabajo().jobs.report(LAIA, id, { reason: 'pide-datos' });
    expect(await trabajo().jobs.search(POL, { category: 'administracion' })).toHaveLength(1);
    await trabajo().jobs.report(POL, id, { reason: 'falsa' });
    expect(await trabajo().jobs.search(POL, { category: 'administracion' })).toEqual([]);
    await expect(trabajo().jobs.get(POL, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('Copia y baja de la cuenta (NUC-13, NUC-14)', () => {
  it('exporta perfil, candidaturas y alertas, y la baja lo borra todo', async () => {
    expect(await trabajo().exportAccount(MARTA)).toBeNull();
    await trabajo().profiles.save(MARTA, profile());
    const { id } = await job('Mozo o moza de almacén');
    await trabajo().applications.apply(MARTA, id, { coverLetter: '', answers: [] });
    await trabajo().alerts.add(MARTA, { q: 'sala' });
    const company = await laiaCompany();
    expect(await trabajo().exportAccount(MARTA)).toMatchObject({
      profile: [{ name: 'Marta Vila' }],
      applications: [{ job: 'Mozo o moza de almacén', company: 'Mercat Verd', status: 'enviada' }],
      alerts: [{ q: 'sala' }],
    });
    await trabajo().purgeAccount(MARTA);
    expect(await trabajo().exportAccount(MARTA)).toBeNull();
    expect((await job('Mozo o moza de almacén', LAIA)).applicants).toBe(0);

    await trabajo().purgeAccount(LAIA);
    expect(await trabajo().companies.mine(LAIA)).toEqual([]);
    await trabajo().profiles.save(POL, profile({ name: 'Pol' }));
    await expect(trabajo().companies.activity(POL, company.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
