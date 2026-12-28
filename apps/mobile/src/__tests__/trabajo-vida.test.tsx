import type { Applicant, Job, JobCard, WorkContract } from '@lumen/contracts';
import { canAgreeHours, isFinished, stateOf, wayOut } from '@/pillars/trabajo/contractState';
import { workToday } from '@/pillars/trabajo/today';
import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { confirmationReplies, mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { fillShift, PROFILE, button, press } from '@/testing/trabajoForms';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const COMPANY = {
  id: id('005a1'),
  name: 'Can Segre',
  sector: 'eventos' as const,
  city: 'Lleida',
  verified: false,
  responseHours: null,
};
const SHIFT: JobCard = {
  id: id('005b1'),
  title: 'Refuerzo de barra',
  company: COMPANY,
  category: 'eventos',
  province: 'lleida',
  schedule: 'horas',
  contract: 'turno',
  shiftDate: workToday(5),
  shiftPlan: { startsAt: '20:30', hours: 5, place: 'Carrer Major 1' },
  salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
  publishedAt: '2026-12-20T10:00:00.000Z',
  applicants: 0,
  applied: null,
  open: true,
};
const JOB: Job = {
  ...SHIFT,
  description: 'Barra y terraza.',
  skills: [],
  questions: [{ id: id('005c1'), text: '¿Tienes experiencia?', options: ['Sí', 'No'] }],
};
const CONTRACT: WorkContract = {
  id: id('005f7'),
  side: 'trabajador',
  jobTitle: 'Refuerzo de barra',
  companyId: COMPANY.id,
  companyName: 'Can Segre',
  workerName: 'Marta Soler',
  payCents: 1100,
  period: 'hora',
  agreement: 'Hostelería',
  hours: 5,
  totalCents: 5500,
  startsOn: workToday(5),
  terms: '',
  companySignedAt: '2026-12-21T10:00:00.000Z',
  workerSignedAt: '2026-12-22T10:00:00.000Z',
  paidAt: null,
  myRating: null,
};
const MINE = '/v1/trabajo/employer/companies';
const PANEL = `${MINE}/${COMPANY.id}`;
const JOB_PATH = `/v1/trabajo/jobs/${JOB.id}`;
const OWN = { ...COMPANY, description: '', restaurantId: null, role: 'propietario' as const };

beforeEach(() => {
  compileWith();
  signedIn();
});

describe('Cómo acaba un contrato (D-239)', () => {
  const past = workToday(-1);
  const asked = { releaseAskedAt: '2026-12-23T10:00:00.000Z' };
  const cancelled = { cancelled: { at: '2026-12-23T10:00:00.000Z', by: 'trabajador' as const } };

  test.each<[string, Partial<WorkContract>, ReturnType<typeof wayOut>]>([
    ['sin firmar, la persona lo rechaza', { workerSignedAt: null }, 'refuse'],
    ['sin firmar, la empresa lo anula', { workerSignedAt: null, side: 'empresa' }, 'void'],
    ['firmado y por venir, la persona renuncia', {}, 'renounce'],
    ['el día del turno ya no se renuncia', { startsOn: workToday(0) }, null],
    ['a petición de la empresa se acepta también después', { startsOn: past, ...asked }, 'accept'],
    ['firmado, la empresa solo puede pedirlo', { side: 'empresa', startsOn: past }, 'ask'],
    ['y lo pide una vez', { side: 'empresa', ...asked }, null],
    ['un puesto fijo empezado no', { side: 'empresa', startsOn: past, period: 'anual' }, null],
    ['pagado, nadie', { paidAt: '2026-12-23T10:00:00.000Z' }, null],
    ['caducado, nadie', { workerSignedAt: null, expired: true }, null],
  ])('%s', (_name, change, expected) => {
    expect(wayOut({ ...CONTRACT, ...change })).toBe(expected);
  });

  test('una renuncia no se confunde con un rechazo, y a quien ya no está no se le paga', () => {
    expect(stateOf({ ...CONTRACT, ...cancelled })).toBe('released');
    expect(stateOf({ ...CONTRACT, ...cancelled, workerSignedAt: null })).toBe('refused');
    expect(stateOf({ ...CONTRACT, side: 'empresa', startsOn: past, workerGone: true })).toBe(
      'signed',
    );
  });

  test('un turno pagado se pliega al valorarlo o a las dos semanas', () => {
    const paid = { ...CONTRACT, startsOn: past, paidAt: '2026-12-23T10:00:00.000Z' };
    expect(isFinished(paid)).toBe(false);
    expect(isFinished({ ...paid, myRating: 5 })).toBe(true);
    expect(isFinished({ ...paid, startsOn: workToday(-15) })).toBe(true);
  });

  test('la persona acepta la petición de la empresa y se le dice que no cobrará', async () => {
    const calls = mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [{ ...CONTRACT, ...asked, needsAccount: true }] },
        { contracts: [{ ...CONTRACT, ...cancelled }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    expect(await screen.findByText(/^Can Segre pide dejar este contrato sin efecto/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir cuenta' })).toBeTruthy();
    await press(/^Ver la petición de Can Segre por Refuerzo de barra, /);
    expect(await screen.findByText(/no se te pagará por él/)).toBeTruthy();
    await press('Aceptar que quede sin efecto');
    await press('Ver contratos anteriores (1)');
    expect(await screen.findByText('Sin efecto')).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/cancellation'))).toBe(true);
  });
});

describe('Horas trabajadas distintas de las firmadas (TRA-27)', () => {
  test('la persona propone otras, y la que le proponen la acepta', async () => {
    const done = {
      ...CONTRACT,
      startsOn: workToday(-2),
      hours: 5,
      totalCents: 5 * CONTRACT.payCents,
    };
    const calls = mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [done] },
        { contracts: [{ ...done, askedHours: { hours: 7, by: 'empresa' } }] },
        { contracts: [{ ...done, workedHours: 7, totalCents: 7 * CONTRACT.payCents }] },
      ],
      [`/v1/trabajo/contracts/${CONTRACT.id}/hours`]: [done, done],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    await press('Fueron otras horas');
    await press('Añadir uno de Horas');
    await press('Proponer 6 horas');
    expect(await screen.findByText(/^Can Segre dice que fueron 7 horas/)).toBeTruthy();
    await press('Aceptar 7 horas');
    expect(await screen.findByText(/^7 horas · /)).toBeTruthy();
    const sent = calls.filter((c) => c.path.endsWith('/hours')).map((c) => c.body);
    expect(sent).toEqual([{ hours: 6 }, { hours: 7 }]);
  });
});

describe('Horas del mismo día del turno (TRA-27)', () => {
  const from = (startsAt: string): WorkContract => ({
    ...CONTRACT,
    startsOn: workToday(),
    hours: 5,
    totalCents: 5 * CONTRACT.payCents,
    shiftPlan: { startsAt, hours: 5, place: '' },
  });

  test.each(['trabajador', 'empresa'] as const)(
    '%s las cambia desde que empieza el turno, no antes',
    (side) => {
      jest.useFakeTimers({ now: new Date(`${workToday()}T15:00:00.000Z`) });
      try {
        expect(canAgreeHours({ ...from('09:00'), side })).toBe(true);
        expect(canAgreeHours({ ...from('23:00'), side })).toBe(false);
        expect(canAgreeHours({ ...from('09:00'), side, paidAt: '2026-12-23T10:00:00.000Z' })).toBe(
          false,
        );
      } finally {
        jest.useRealTimers();
      }
    },
  );

  test('quien trabaja contesta el mismo día a lo que propone la empresa', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [{ ...from('00:00'), askedHours: { hours: 7, by: 'empresa' } }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    expect(await screen.findByRole('button', { name: 'Aceptar 7 horas' })).toBeTruthy();
  });
});

describe('Turnos con su horario (TRA-24)', () => {
  test('la ficha dice de qué hora a qué hora, dónde y cuánto se cobra', async () => {
    mockServer({ [JOB_PATH]: [{ ...JOB, applied: 'finalista', signed: true }] });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${JOB.id}` });
    expect(await screen.findByText(/ · 20:30\s–\s01:30$/)).toBeTruthy();
    expect(screen.getByText('Carrer Major 1')).toBeTruthy();
    expect(screen.getByText(/^55,00\s€ brutos$/)).toBeTruthy();
    expect(screen.getByText('Con contrato')).toBeTruthy();
  });

  test('publicar manda el horario, y una hora imposible no pasa', async () => {
    const calls = mockServer({ [MINE]: [{ companies: [OWN] }], [`${PANEL}/jobs`]: [JOB] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    await fillShift(workToday(3), '11');
    expect(screen.getByText(/^5 horas · 55,00\s€ brutos$/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Hora de inicio'), '2570');
    await press('Publicar oferta');
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.changeText(screen.getByLabelText('Hora de inicio'), '2030');
    await press('Publicar oferta');
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toMatchObject({
        category: 'eventos',
        shiftPlan: { startsAt: '20:30', hours: 5, place: '' },
      }),
    );
  });
});

describe('Corregir y reabrir una oferta (D-240)', () => {
  const EDIT = `/trabajo/empresas/${COMPANY.id}/publicar?oferta=${JOB.id}`;
  const CHANGE = `/v1/trabajo/employer/jobs/${JOB.id}`;
  const open = async (job: Job) => {
    const calls = mockServer({
      [MINE]: [{ companies: [OWN] }],
      [JOB_PATH]: [job],
      [CHANGE]: [job],
    });
    await renderRouter(routes(), { initialUrl: EDIT });
    expect(await screen.findByDisplayValue('Refuerzo de barra')).toBeTruthy();
    return calls;
  };

  test('sin inscritos se cambia todo, y las preguntas conservan sus opciones', async () => {
    const calls = await open(JOB);
    // Sin cambios no hay nada que guardar.
    await press('Guardar');
    expect(calls.some((c) => c.path === CHANGE)).toBe(false);
    await fireEvent.changeText(screen.getByLabelText('Puesto'), 'Refuerzo de cocina');
    await press('Guardar');
    await waitFor(() =>
      expect(calls.find((c) => c.path === CHANGE)?.body).toMatchObject({
        title: 'Refuerzo de cocina',
        shiftDate: JOB.shiftDate,
        shiftPlan: JOB.shiftPlan,
        questions: [{ text: '¿Tienes experiencia?', options: ['Sí', 'No'] }],
      }),
    );
  });

  test('con inscritos no se ofrece lo que ya no cambia, y el sueldo no baja', async () => {
    const calls = await open({
      ...JOB,
      applicants: 2,
      salary: { ...JOB.salary, minCents: 1500, maxCents: 1500 },
    });
    expect(screen.getByText(/^Hay 2 personas inscritas/)).toBeTruthy();
    expect(screen.queryByLabelText('Día del turno')).toBeNull();
    expect(screen.queryByLabelText('Preguntas para quien se inscribe')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Bruto por hora (€)'), '14');
    expect(screen.getByText('Con gente inscrita no puede bajar')).toBeTruthy();
    await press('Guardar');
    expect(calls.some((c) => c.path === CHANGE)).toBe(false);
  });

  const candidates = async (job: Partial<Job>, applicants: Partial<Applicant>[] = []) => {
    const base = {
      id: id('005d1'),
      status: 'finalista',
      createdAt: '2026-12-21T10:00:00.000Z',
      profile: PROFILE,
      coverLetter: '',
      answers: [],
      rating: null,
      chatWith: null,
      contracted: false,
    };
    const list = {
      applicants: applicants.map((applicant) => ({ ...base, ...applicant })),
      totals: {
        vista: 0,
        'en-proceso': 0,
        finalista: applicants.filter((applicant) => !applicant.hired).length,
        contratada: applicants.filter((applicant) => applicant.hired).length,
        descartada: 0,
      },
    };
    const calls = mockServer({
      [MINE]: [{ companies: [OWN] }],
      [`${CHANGE}/applicants`]: [list, list],
      [JOB_PATH]: [{ ...JOB, ...job }, JOB, JOB],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/candidatos/${JOB.id}` });
    await screen.findByText('Refuerzo de barra');
    return calls;
  };

  test('volver con cambios pregunta antes de perderlos', async () => {
    await candidates({});
    await press('Editar oferta');
    await fireEvent.changeText(await screen.findByLabelText('Puesto'), 'Otro');
    await press('Atrás');
    expect(await screen.findByText('¿Salir sin guardar?')).toBeTruthy();
    await press('Seguir editando');
    expect(screen.getByDisplayValue('Otro')).toBeTruthy();
    await press('Atrás');
    await press('Salir sin guardar');
    expect(await button('Editar oferta')).toBeTruthy();
    expect(screen.queryByDisplayValue('Otro')).toBeNull();
  });

  test('una cerrada se reabre', async () => {
    const calls = await candidates({ open: false });
    await press('Reabrir oferta');
    expect(await button('Editar oferta')).toBeTruthy();
    expect(calls.some((c) => c.path === `${CHANGE}/reopening`)).toBe(true);
  });

  test('un turno pasado ni se reabre ni se corrige: solo se repite', async () => {
    await candidates({ open: false, shiftDate: workToday(-1) });
    expect(await button('Repetir oferta')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Editar|Reabrir|Cerrar) oferta$/ })).toBeNull();
  });

  test('con alguien contratado se propone cerrarla; la candidatura propia no se decide', async () => {
    await candidates({}, [
      { contracted: true, hired: true },
      { id: id('005d2'), own: true, profile: { ...PROFILE, name: 'Pol Vidal' } },
    ]);
    expect(await screen.findByText('Ya has contratado a alguien')).toBeTruthy();
    expect(screen.getByText(/^Es tu candidatura/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /: Pol Vidal$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Enviar contrato/ })).toBeNull();
  });

  test('un finalista marcado de más vuelve a proceso, salvo con el contrato enviado', async () => {
    await candidates({}, [
      {},
      { id: id('005d2'), contracted: true, profile: { ...PROFILE, name: 'Pol Vidal' } },
    ]);
    expect(await button('Volver a en proceso: Marta Soler')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Volver a en proceso: Pol Vidal' })).toBeNull();
  });
});

describe('La empresa (EMP-01, TRA-22)', () => {
  test('quien la tiene cambia sus datos y ve por qué no sale en la búsqueda', async () => {
    const calls = mockServer({
      [MINE]: [
        { companies: [{ ...OWN, unseen: true }] },
        { companies: [{ ...OWN, city: 'Girona' }] },
      ],
      [`${PANEL}/jobs`]: [{ jobs: [{ ...SHIFT, applicants: 3, hires: 1 }] }],
      [PANEL]: [{ ...OWN, city: 'Girona' }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect(await screen.findByText('Tu empresa no se ve ahora mismo')).toBeTruthy();
    expect(await screen.findByText(/^1\scon\scontrato · 3 personas inscritas/)).toBeTruthy();
    await press(/^Datos de la empresa/);
    await fireEvent.changeText(await screen.findByLabelText('Ciudad'), 'Girona');
    await press('Guardar');
    await waitFor(() => expect(screen.queryByText('Tu empresa no se ve ahora mismo')).toBeNull());
    expect(calls.find((c) => c.path === PANEL)?.body).toMatchObject({
      name: 'Can Segre',
      city: 'Girona',
    });
  });

  test('pasarla a otra persona pide confirmación y el código', async () => {
    const members = [
      { accountId: id('00300'), name: 'Laia Giró', role: 'propietario' },
      { accountId: id('00201'), name: 'Pol Vidal', role: 'gestor' },
      { accountId: id('00202'), name: 'Nil Roca', role: 'gestor', pending: true },
    ];
    const calls = mockServer({
      [MINE]: [{ companies: [OWN] }, { companies: [OWN] }],
      [`${PANEL}/members`]: [
        { members },
        { members: members.map((m) => (m.name === 'Pol Vidal' ? { ...m, offered: true } : m)) },
      ],
      [`${PANEL}/owner`]: [serverFailure(403, 'CONFIRMATION_REQUIRED'), null],
      ...confirmationReplies(),
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/equipo` });
    // Quien aún no ha aceptado la invitación no puede recibirla.
    expect(await button('Ofrecer la empresa a Pol Vidal')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ofrecer la empresa a Nil Roca' })).toBeNull();
    await press('Ofrecer la empresa a Pol Vidal');
    await press('Ofrecer la empresa');
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await press('Confirmar');
    // Sigue siendo suya hasta que acepte, y mientras tanto puede echarse atrás.
    expect(await screen.findByText(/^Has ofrecido la empresa a Pol Vidal/)).toBeTruthy();
    expect(calls.filter((c) => c.path === `${PANEL}/owner`).at(-1)?.body).toEqual({
      accountId: id('00201'),
    });
    expect(await button('Dejar de ofrecerla')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ofrecer la empresa a Pol Vidal' })).toBeNull();
  });

  test('a quien se la ofrecen la acepta desde Mis empresas', async () => {
    const calls = mockServer({
      [MINE]: [{ companies: [{ ...OWN, role: 'gestor', offered: true }] }, { companies: [OWN] }],
      '/v1/trabajo/employer/invitations': [{ companies: [] }, { companies: [] }],
      [`${PANEL}/owner`]: [null],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/empresas' });
    await press('Aceptar la empresa Can Segre');
    await waitFor(() => expect(screen.queryByText('Te ofrecen una empresa')).toBeNull());
    expect(calls.some((c) => c.path === `${PANEL}/owner`)).toBe(true);
  });

  test('sin perfil profesional no se rellena la empresa en balde', async () => {
    mockServer({
      [MINE]: [{ companies: [] }],
      '/v1/trabajo/profile': [{ profile: null }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/empresas' });
    await press('Nueva empresa');
    expect(await button('Crear perfil')).toBeTruthy();
    expect(screen.queryByLabelText('Nombre de la empresa')).toBeNull();
  });
});

describe('Buscar e inscribirse (TRA-02, TRA-05)', () => {
  test('la lista sigue con la página siguiente', async () => {
    const calls = mockServer({
      '/v1/trabajo/jobs': [
        { jobs: [SHIFT], next: SHIFT.id },
        { jobs: [{ ...SHIFT, id: id('005b2'), title: 'Turno de cocina' }] },
      ],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    await press('Ver más');
    expect(await screen.findByText('Turno de cocina')).toBeTruthy();
    expect(screen.getByText('Refuerzo de barra')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
    expect(calls.filter((c) => c.path === '/v1/trabajo/jobs').at(-1)?.query).toBe(
      `?after=${SHIFT.id}`,
    );
  });

  test('un sueldo que no se entiende se dice en vez de quitar el filtro', async () => {
    mockServer({
      '/v1/trabajo/jobs': [{ jobs: [SHIFT] }],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    await press('Filtros');
    await fireEvent.changeText(await screen.findByLabelText('Desde (€ brutos al año)'), '18 mil');
    await press('Ver ofertas');
    expect(screen.getByText('Escribe solo la cifra: 18.000')).toBeTruthy();
  });

  test('una carta guardada no pisa lo que se ha escrito sin preguntar', async () => {
    mockServer({
      [JOB_PATH]: [{ ...JOB, questions: [] }],
      '/v1/trabajo/profile': [{ profile: PROFILE }],
      '/v1/trabajo/letters': [
        { letters: [{ id: id('00e01'), title: 'Hostelería', text: 'Llevo cinco años.' }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${JOB.id}` });
    await press('Inscribirme');
    await fireEvent.changeText(await screen.findByLabelText('Carta de presentación'), 'Hola.');
    await press('Hostelería');
    expect(await screen.findByText('¿Cambiar lo que has escrito?')).toBeTruthy();
    expect(screen.getByDisplayValue('Hola.')).toBeTruthy();
    await press('Usar la carta');
    expect(await screen.findByDisplayValue('Llevo cinco años.')).toBeTruthy();
  });
});
