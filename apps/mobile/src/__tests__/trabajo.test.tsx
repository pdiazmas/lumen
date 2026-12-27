import type {
  Applicant,
  Application,
  Job,
  JobCard,
  WorkContract,
  WorkProfile,
} from '@lumen/contracts';
import * as Sharing from 'expo-sharing';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { dayFromToday } from '@/shell/calendarDay';
import { withSearch } from '@/pillars/trabajo/recentSearches';
import { confirmationReplies, mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { useSession } from '@/state/session';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const COMPANY = {
  id: id('005a1'),
  name: 'Can Segre',
  sector: 'hosteleria' as const,
  city: 'Lleida',
  verified: true,
  responseHours: 6,
};
const CARD: JobCard = {
  id: id('005b1'),
  title: 'Camarero o camarera de sala',
  company: COMPANY,
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'indefinido',
  shiftDate: null,
  salary: {
    minCents: 1_950_000,
    maxCents: 2_150_000,
    period: 'anual',
    agreement: 'Convenio de hostelería de Cataluña',
  },
  publishedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  applicants: 4,
  applied: null,
  open: true,
};
const TODAY = dayFromToday(0);
const SHIFT: JobCard = {
  ...CARD,
  id: id('005b2'),
  title: 'Refuerzo de sala',
  schedule: 'horas',
  contract: 'turno',
  shiftDate: null,
  salary: { ...CARD.salary, minCents: 1100, maxCents: 1100, period: 'hora' },
  applicants: 0,
};
const JOB: Job = {
  ...CARD,
  description: 'Servicio de comidas y cenas en sala de 60 comensales.',
  skills: ['sala', 'catalán'],
  questions: [
    { id: id('005c1'), text: '¿Tienes experiencia en sala?', options: ['Sí', 'No'] },
    { id: id('005c2'), text: '¿Qué días puedes empezar?', options: null },
  ],
};
const PROFILE: WorkProfile = {
  name: 'Marta Soler',
  headline: 'Camarera con cinco años de sala',
  about: '',
  province: 'lleida',
  experience: [{ role: 'Camarera', company: 'Bar Central', fromYear: 2021, toYear: null }],
  education: [],
  skills: ['sala', 'catalán'],
  languages: [],
  availability: 'inmediata',
  openToWork: true,
};
const application = (change: Partial<Application> = {}): Application => ({
  id: id('005d1'),
  job: { ...CARD, applied: 'en-proceso' },
  status: 'en-proceso',
  hired: false,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-21T10:00:00.000Z',
  ...change,
});
const contract = (change: Partial<WorkContract> = {}): WorkContract => ({
  id: id('005f7'),
  side: 'trabajador',
  jobTitle: 'Refuerzo de sala',
  companyId: COMPANY.id,
  companyName: 'Can Segre',
  workerName: 'Marta Soler',
  payCents: 1100,
  period: 'hora',
  agreement: 'Convenio de hostelería de Cataluña',
  hours: 5,
  totalCents: 5500,
  startsOn: TODAY,
  terms: 'De 20:00 a 01:00.',
  companySignedAt: '2026-12-21T10:00:00.000Z',
  workerSignedAt: null,
  paidAt: null,
  myRating: null,
  ...change,
});
const JOB_PATH = `/v1/trabajo/jobs/${CARD.id}`;

beforeEach(() => signedIn());

describe('Portada de Trabajo (TRA-05, TRA-07, TRA-13, TRA-33)', () => {
  test('enseña recomendadas y ofertas con su salario, filtra y guarda la búsqueda como alerta', async () => {
    const calls = mockServer({
      '/v1/trabajo/jobs': [{ jobs: [CARD, SHIFT] }, { jobs: [SHIFT] }],
      '/v1/trabajo/jobs/recommended': [{ jobs: [CARD] }],
      '/v1/trabajo/alerts': [{ id: id('005e1'), query: { schedule: 'horas' }, fresh: 0 }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    expect(await screen.findByText('Recomendadas para ti')).toBeTruthy();
    // La recomendada no se repite debajo.
    expect(screen.getByText('1 oferta reciente')).toBeTruthy();
    expect(screen.getAllByText(/19\.500\s€ – 21\.500\s€ brutos al año/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^11\s€ brutos por hora$/)).toBeTruthy();
    expect(screen.getAllByText('4 personas inscritas').length).toBeGreaterThan(0);
    expect(screen.getByText('Nadie inscrito aún')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Por horas' }));
    expect(await screen.findByText('1 resultado')).toBeTruthy();
    expect(screen.queryByText('Recomendadas para ti')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Crear alerta' }));
    expect(await screen.findByText('Alerta creada')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/trabajo/alerts')?.body).toEqual({ schedule: 'horas' });
    expect(calls.filter((c) => c.path === '/v1/trabajo/jobs').map((c) => c.query)).toEqual([
      undefined,
      '?schedule=horas',
    ]);
  });

  test('los turnos por horas se buscan por día y la tarjeta dice cuándo son (TRA-24)', async () => {
    const tomorrow = dayFromToday(1);
    const calls = mockServer({
      '/v1/trabajo/jobs': [
        { jobs: [CARD, SHIFT] },
        { jobs: [SHIFT] },
        { jobs: [{ ...SHIFT, shiftDate: tomorrow }] },
      ],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    await screen.findByText('2 ofertas recientes');
    expect(screen.queryByRole('button', { name: 'Turnos del día: Mañana' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Por horas' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Turnos del día: Mañana' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/trabajo/jobs').at(-1)?.query).toBe(
        `?schedule=horas&shiftDate=${tomorrow}`,
      ),
    );
    // «Mañana» sale en el filtro y, además, en la tarjeta del turno.
    await waitFor(() => expect(screen.getAllByText('Mañana')).toHaveLength(2));
  });

  test('una búsqueda hecha queda a mano para repetirla y se puede borrar (TRA-07)', async () => {
    const calls = mockServer({
      '/v1/trabajo/jobs': [
        { jobs: [CARD] },
        { jobs: [SHIFT] },
        { jobs: [CARD] },
        { jobs: [SHIFT] },
      ],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    const field = await screen.findByLabelText('Buscar empleo');
    expect(screen.queryByText('Búsquedas recientes')).toBeNull();
    await fireEvent.changeText(field, 'camarero');
    await fireEvent(field, 'submitEditing');
    await fireEvent.changeText(field, '');
    expect(await screen.findByText('Búsquedas recientes')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Buscar otra vez «camarero»' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/trabajo/jobs').at(-1)?.query).toBe('?q=camarero'),
    );
    await fireEvent.changeText(field, '');
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar' }));
    expect(screen.queryByText('Búsquedas recientes')).toBeNull();
    expect(withSearch(['a', 'b', 'c', 'd', 'e'], ' B ')).toEqual(['B', 'a', 'c', 'd', 'e']);
    expect(withSearch(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['f', 'a', 'b', 'c', 'd']);
  });

  test('sin ofertas lo dice', async () => {
    mockServer({
      '/v1/trabajo/jobs': [{ jobs: [] }],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    expect(await screen.findByText('No hay ofertas así')).toBeTruthy();
  });
});

describe('Ficha de la oferta (TRA-10, TRA-15, TRA-20, TRA-36)', () => {
  test('enseña salario, convenio y empresa verificada, y se inscribe contestando las preguntas', async () => {
    const calls = mockServer({
      [JOB_PATH]: [JOB, { ...JOB, applied: 'enviada', applicants: 5 }],
      [`${JOB_PATH}/applications`]: [application({ status: 'enviada' })],
      '/v1/trabajo/profile': [{ profile: PROFILE }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${CARD.id}` });
    expect(await screen.findByText('Convenio de hostelería de Cataluña')).toBeTruthy();
    expect(screen.getByText('Lleida · Responde en 6 horas')).toBeTruthy();
    expect(screen.getByText('Verificada')).toBeTruthy();
    expect(screen.queryByText('Empresa sin verificar')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Inscribirme' }));
    await screen.findByRole('button', { name: 'Enviar candidatura' });
    const send = () => screen.getByRole('button', { name: 'Enviar candidatura' });
    // Sin contestar todo, el botón no envía.
    await fireEvent.press(send());
    expect(calls.some((c) => c.path.endsWith('/applications'))).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Sí' }));
    await fireEvent.changeText(screen.getByLabelText('¿Qué días puedes empezar?'), ' El lunes ');
    await fireEvent.press(send());
    expect(await screen.findByRole('button', { name: 'Ver mis candidaturas' })).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/applications'))?.body).toEqual({
      coverLetter: '',
      answers: [
        { questionId: id('005c1'), answer: 'Sí' },
        { questionId: id('005c2'), answer: 'El lunes' },
      ],
    });
  });

  test('sin perfil profesional ofrece crearlo, y una empresa sin verificar lleva aviso', async () => {
    mockServer({
      [JOB_PATH]: [
        { ...JOB, questions: [], company: { ...COMPANY, verified: false, responseHours: null } },
      ],
      '/v1/trabajo/profile': [{ profile: null }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${CARD.id}` });
    expect(await screen.findByText('Empresa sin verificar')).toBeTruthy();
    // Se avisa antes de enseñar el formulario: no se contesta nada en balde.
    await fireEvent.press(screen.getByRole('button', { name: 'Inscribirme' }));
    expect(await screen.findByText('Falta tu perfil profesional')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enviar candidatura' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Crear perfil' })).toBeTruthy();
  });

  test('denunciar la oferta envía el motivo elegido', async () => {
    const calls = mockServer({ [JOB_PATH]: [JOB] });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar oferta' }));
    await fireEvent.press(screen.getByText('Pide dinero para empezar'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText('Denuncia enviada')).toBeTruthy();
    expect(calls.find((c) => c.path === `${JOB_PATH}/reports`)?.body).toEqual({
      reason: 'pide-dinero',
    });
  });

  test('sin la edad verificada no se dice que la oferta ha cerrado: se lleva a verificarla (V5-06)', async () => {
    useSession.setState({ account: { ...useSession.getState().account!, verified: false } });
    mockServer({ [JOB_PATH]: [serverFailure(403, 'FORBIDDEN')] });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${CARD.id}` });
    expect(await screen.findByRole('button', { name: 'Verificar' })).toBeTruthy();
    expect(screen.queryByText('Esta oferta ya no está')).toBeNull();
  });

  test('una oferta retirada lo dice', async () => {
    useSession.setState({ account: { ...useSession.getState().account!, verified: true } });
    mockServer({ [JOB_PATH]: [serverFailure(404, 'NOT_FOUND')] });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${CARD.id}` });
    expect(await screen.findByText('Esta oferta ya no está')).toBeTruthy();
  });
});

describe('Candidaturas y alertas (TRA-12, TRA-13)', () => {
  test('enseña el estado de cada candidatura y retirarla pide confirmación', async () => {
    const calls = mockServer({
      '/v1/trabajo/applications': [{ applications: [application()] }, { applications: [] }],
      '/v1/trabajo/contracts': [{ contracts: [] }, { contracts: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    expect(await screen.findByText('En proceso')).toBeTruthy();
    expect(screen.getByText('Can Segre · Lleida · Jornada completa')).toBeTruthy();
    const withdraw = 'Retirar la candidatura a Camarero o camarera de sala';
    // Fuera de la tarjeta que se toca entera: VoiceOver no entra en los botones de dentro de otro.
    let parent = screen.getByRole('button', { name: withdraw }).parent;
    while (parent) {
      expect(parent.props.accessibilityRole).not.toBe('button');
      parent = parent.parent;
    }
    await fireEvent.press(screen.getByRole('button', { name: withdraw }));
    await fireEvent.press(screen.getByRole('button', { name: 'Retirar' }));
    expect(await screen.findByText('Aún no te has inscrito')).toBeTruthy();
    expect(calls.some((c) => c.path === `/v1/trabajo/applications/${application().id}`)).toBe(true);
  });

  test('con el contrato firmado consta como contratación y ya no se ofrece retirarla', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [application({ hired: true })] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    // Ya está arriba, entre los contratos: aquí queda plegada.
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Ver las que acabaron en contrato' }),
    );
    expect(await screen.findByText('Con contrato')).toBeTruthy();
    expect(screen.queryByText('En proceso')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Retirar/ })).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Ocultar las que acabaron en contrato' }),
    );
    expect(screen.queryByText('Con contrato')).toBeNull();
  });

  test('las alertas dicen cuántas ofertas nuevas tienen', async () => {
    mockServer({
      '/v1/trabajo/alerts': [
        {
          alerts: [
            { id: id('005e1'), query: { q: 'sala', category: 'hosteleria' }, fresh: 2 },
            { id: id('005e2'), query: {}, fresh: 0 },
          ],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/alertas' });
    expect(await screen.findByText('sala · Hostelería')).toBeTruthy();
    expect(screen.getByText('2 ofertas nuevas')).toBeTruthy();
    expect(screen.getByText('Todas las ofertas')).toBeTruthy();
    expect(screen.getByText('Sin ofertas nuevas')).toBeTruthy();
  });
});

describe('Contrato y valoración (TRA-26, TRA-28)', () => {
  test('el contrato se lee entero antes de firmar, y después se puede valorar a la empresa', async () => {
    const pending = contract();
    const signed = { ...pending, workerSignedAt: '2026-12-22T10:00:00.000Z' };
    const calls = mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [pending] },
        { contracts: [signed] },
        { contracts: [{ ...signed, myRating: 4 }] },
      ],
      [`/v1/trabajo/contracts/${pending.id}/signature`]: [signed],
      [`/v1/trabajo/contracts/${pending.id}/ratings`]: [{ ...signed, myRating: 4 }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    expect(await screen.findByText('Pendiente de firma')).toBeTruthy();
    expect(screen.getByText(/^5 horas · 55,00\s€ brutos$/)).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: /^Revisar y firmar el contrato de Refuerzo de sala, / }),
    );
    expect(await screen.findByText('De 20:00 a 01:00.')).toBeTruthy();
    expect(screen.getByText('Convenio de hostelería de Cataluña')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Firmar contrato' }));
    expect(await screen.findByText('Firmado')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: /^Valorar a Can Segre por / }));
    await fireEvent.press(screen.getByRole('button', { name: '4 estrellas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar valoración' }));
    expect(await screen.findByText('Tu valoración: 4 estrellas')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/ratings'))?.body).toEqual({ stars: 4 });
  });
});

describe('Perfil profesional (TRA-01, TRA-03, NUC-06)', () => {
  test('rellena el formulario con lo guardado, añade una etapa y guarda las habilidades limpias', async () => {
    const calls = mockServer({ '/v1/trabajo/profile': [{ profile: PROFILE }, PROFILE] });
    await renderRouter(routes(), { initialUrl: '/trabajo/perfil' });
    expect(await screen.findByDisplayValue('Marta Soler')).toBeTruthy();
    expect(screen.getByText('Bar Central · 2021 – hoy')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Habilidades'), 'Sala, caja ,, sala');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir formación' }));
    await fireEvent.changeText(screen.getByLabelText('Título'), 'Grado medio de servicios');
    await fireEvent.changeText(screen.getByLabelText('Centro'), 'Institut Torre Vicens');
    await fireEvent.changeText(screen.getByLabelText('Desde (año)'), '2018');
    await fireEvent.changeText(screen.getByLabelText('Hasta (año)'), '2020');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir' }));
    expect(await screen.findByText('Institut Torre Vicens · 2018 – 2020')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Perfil guardado')).toBeTruthy();
    // Con otro cambio sin guardar, dejar puesto «Perfil guardado» engañaría.
    await fireEvent.changeText(screen.getByLabelText('Titular'), 'Jefa de sala');
    expect(screen.queryByText('Perfil guardado')).toBeNull();
    const saved = calls.find((c) => c.path === '/v1/trabajo/profile' && c.body)?.body;
    expect(saved).toMatchObject({
      name: 'Marta Soler',
      skills: ['sala', 'caja'],
      education: [
        {
          title: 'Grado medio de servicios',
          school: 'Institut Torre Vicens',
          fromYear: 2018,
          toYear: 2020,
        },
      ],
    });
    expect(screen.getByText('Mis empresas')).toBeTruthy();
  });

  test('sin identidad verificada se pide antes de rellenar nada', async () => {
    mockServer({ '/v1/trabajo/profile': [{ profile: null }] });
    await renderRouter(routes(), { initialUrl: '/trabajo/perfil' });
    expect(await screen.findByText('Verifica tu identidad')).toBeTruthy();
    expect(screen.queryByLabelText('Nombre y apellidos')).toBeNull();
  });
});

/** Mis empresas, con el rol que se pida en Can Segre. */
const mine = (role: 'propietario' | 'gestor' | 'empleado') => ({
  companies: [{ ...COMPANY, description: '', restaurantId: null, role }],
});

describe('Empresa (TRA-16, TRA-33, EMP-01, EMP-08)', () => {
  const PANEL = `/v1/trabajo/employer/companies/${COMPANY.id}`;

  test('publicar exige salario y convenio, y los envía en céntimos', async () => {
    const calls = mockServer({
      '/v1/trabajo/employer/companies': [mine('gestor')],
      [`${PANEL}/jobs`]: [JOB],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    await fireEvent.changeText(await screen.findByLabelText('Puesto'), 'Ayudante de cocina');
    await fireEvent.changeText(screen.getByLabelText('Descripción'), 'Mise en place y limpieza.');
    // Sin salario ni convenio no se envía nada.
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar oferta' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.changeText(screen.getByLabelText('Sueldo bruto al año (€)'), '18.000');
    await fireEvent.changeText(screen.getByLabelText('Hasta (€)'), '19.500,50');
    await fireEvent.changeText(
      screen.getByLabelText('Convenio aplicable'),
      'Hostelería de Cataluña',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Preguntas para quien se inscribe'),
      '¿Tienes carné de manipulador?\n\n¿Puedes empezar en enero?',
    );
    // La provincia no viene puesta: sin elegirla se publicaba en Barcelona.
    expect(screen.getByText('Te falta: Dónde')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Girona' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar oferta' }));
    await waitFor(() => expect(calls.some((c) => c.body)).toBe(true));
    expect(calls.find((c) => c.body)?.body).toMatchObject({
      title: 'Ayudante de cocina',
      province: 'girona',
      questions: [
        { text: '¿Tienes carné de manipulador?', options: null },
        { text: '¿Puedes empezar en enero?', options: null },
      ],
      contract: 'indefinido',
      shiftDate: null,
      salary: {
        minCents: 1_800_000,
        maxCents: 1_950_050,
        period: 'anual',
        agreement: 'Hostelería de Cataluña',
      },
    });
  });

  test('el propietario añade a alguien al equipo por su usuario y lo quita (EMP-01)', async () => {
    const TEAM = `${PANEL}/members`;
    const owner = { accountId: COMPANY.id, name: 'Laia Soler', role: 'propietario' };
    const pol = { accountId: JOB.id, name: 'Pol Vidal', role: 'gestor' };
    const mine = {
      companies: [{ ...COMPANY, description: '', restaurantId: null, role: 'propietario' }],
    };
    const calls = mockServer({
      [TEAM]: [{ members: [owner] }, null, { members: [owner, pol] }, { members: [owner] }],
      // La pantalla vuelve a pedir el rol propio cada vez que recarga el equipo.
      '/v1/trabajo/employer/companies': [mine, mine, mine],
      [`${TEAM}/${pol.accountId}`]: [null],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/equipo` });
    await fireEvent.changeText(await screen.findByLabelText('Usuario de LUMEN'), '@PolVidal');
    await fireEvent.press(screen.getByRole('button', { name: 'Invitar al equipo' }));
    expect(await screen.findByText('Pol Vidal')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ username: 'polvidal', role: 'empleado' });
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar a Pol Vidal del equipo' }));
    // Quitar pide confirmación.
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar' }));
    await waitFor(() => expect(screen.queryByText('Pol Vidal')).toBeNull());
    expect(calls.some((c) => c.path === `${TEAM}/${pol.accountId}`)).toBe(true);
  });

  test('el panel enseña ofertas con inscritos y el registro de actividad', async () => {
    mockServer({
      '/v1/trabajo/employer/companies': [mine('propietario')],
      [`${PANEL}/jobs`]: [{ jobs: [CARD, { ...SHIFT, open: false }] }],
      [`${PANEL}/stats`]: [
        { openJobs: 1, applications: 4, contractsSigned: 1, paidCents: 5500, rating: null },
      ],
      [`${PANEL}/activity`]: [
        {
          activity: [
            {
              id: id('005f1'),
              action: 'oferta-publicada',
              actorName: 'Laia Giró',
              subject: 'Refuerzo de sala',
              at: '2026-12-21T10:00:00.000Z',
            },
          ],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect(await screen.findByText('Oferta publicada: Refuerzo de sala')).toBeTruthy();
    expect(await screen.findByLabelText(/^Pagado en turnos: 55,00\s€$/)).toBeTruthy();
    expect(screen.getByLabelText('Candidaturas recibidas: 4')).toBeTruthy();
    expect(screen.getByText(/^Laia Giró · /)).toBeTruthy();
    expect(screen.getByText('4 personas inscritas')).toBeTruthy();
    expect(screen.getByText('Cerrada')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Cerrar la oferta Camarero o camarera de sala' }),
    ).toBeTruthy();
  });

  test('los candidatos enseñan perfil y respuestas, y se mueven de estado', async () => {
    const applicant: Applicant = {
      id: id('005d1'),
      status: 'vista',
      createdAt: '2026-12-21T10:00:00.000Z',
      profile: PROFILE,
      coverLetter: 'Me encantaría trabajar con vosotros.',
      answers: [{ question: '¿Tienes experiencia en sala?', answer: 'Sí' }],
      rating: { average: 4.5, count: 2 },
      chatWith: null,
      contracted: false,
    };
    const path = `/v1/trabajo/employer/jobs/${CARD.id}/applicants`;
    const calls = mockServer({
      [JOB_PATH]: [JOB],
      [path]: [
        { applicants: [applicant] },
        { applicants: [{ ...applicant, status: 'en-proceso' }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/candidatos/${CARD.id}` });
    expect(await screen.findByText('Marta Soler')).toBeTruthy();
    expect(screen.getByText('Lleida · Inmediata · Camarera, Bar Central')).toBeTruthy();
    expect(screen.getByText('Me encantaría trabajar con vosotros.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pasar a proceso: Marta Soler' }));
    expect(
      await screen.findByRole('button', { name: 'Marcar finalista: Marta Soler' }),
    ).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/status'))?.body).toEqual({ status: 'en-proceso' });
  });

  test('a una persona finalista se le envía el contrato; en un turno hacen falta las horas', async () => {
    const finalist: Applicant = {
      id: id('005d1'),
      status: 'finalista',
      createdAt: '2026-12-21T10:00:00.000Z',
      profile: PROFILE,
      coverLetter: '',
      answers: [],
      rating: null,
      chatWith: id('005e9'),
      contracted: false,
    };
    const calls = mockServer({
      [`/v1/trabajo/employer/jobs/${SHIFT.id}/applicants`]: [
        { applicants: [finalist] },
        { applicants: [{ ...finalist, contracted: true }] },
      ],
      [`/v1/trabajo/jobs/${SHIFT.id}`]: [{ ...JOB, ...SHIFT, shiftDate: TODAY }],
      [`/v1/trabajo/employer/applications/${finalist.id}/contract`]: [
        contract({ side: 'empresa' }),
      ],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/candidatos/${SHIFT.id}` });
    // A una persona finalista se le puede escribir en modo Trabajo (TRA-14).
    expect(await screen.findByRole('button', { name: 'Escribir a Marta Soler' })).toBeTruthy();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Enviar contrato a Marta Soler' }),
    );
    // El día es el de la oferta: no se pregunta.
    expect(screen.getByText('Día del turno: Hoy')).toBeTruthy();
    expect(screen.queryByLabelText('Empieza')).toBeNull();
    const send = () => screen.getByRole('button', { name: 'Enviar contrato' });
    // Sin las horas del turno no se envía.
    await fireEvent.press(send());
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.changeText(await screen.findByLabelText('Horas'), '5');
    expect(screen.getByText(/^5 horas · 55,00\s€ brutos$/)).toBeTruthy();
    await fireEvent.press(send());
    expect(await screen.findByText('Contrato enviado')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      startsOn: TODAY,
      hours: 5,
      terms: '',
    });
  });

  test('pagar el turno pasa por la hoja de pago con el importe y a quién va', async () => {
    const signed = contract({ side: 'empresa', workerSignedAt: '2026-12-22T10:00:00.000Z' });
    const calls = mockServer({
      '/v1/trabajo/employer/companies': [mine('gestor')],
      [`${PANEL}/jobs`]: [{ jobs: [] }, { jobs: [] }],
      [`${PANEL}/activity`]: [{ activity: [] }, { activity: [] }],
      [`${PANEL}/contracts`]: [
        { contracts: [signed] },
        { contracts: [{ ...signed, paidAt: '2026-12-22T11:00:00.000Z' }] },
      ],
      [`/v1/trabajo/employer/contracts/${signed.id}/payment`]: [
        serverFailure(403, 'CONFIRMATION_REQUIRED'),
        signed,
      ],
      ...confirmationReplies(),
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    await fireEvent.press(
      await screen.findByRole('button', {
        name: /^Pagar 55,00\s€ a Marta Soler por Refuerzo de sala, /,
      }),
    );
    expect(await screen.findByText('Pagar el turno')).toBeTruthy();
    expect(screen.getByText(/^5 horas a 11,00\s€$/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar' }));
    // El servidor pide confirmar la identidad antes de pagar (R7A-05): después se paga solo.
    await fireEvent.changeText(await screen.findByLabelText('Código de verificación'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    // Pagado y sin valorar sigue a la vista: plegado, no se valoraba nunca.
    expect(await screen.findByText('Pagado')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Valorar a Marta Soler por / })).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/payment'))?.body).toEqual({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });
});

describe('Empleo en restaurantes (TRA-29)', () => {
  test('desde el panel del restaurante se elige la empresa y queda enlazada', async () => {
    const place = id('004a1');
    const mine = (restaurantId: string | null) => ({
      companies: [{ ...COMPANY, description: '', role: 'propietario', restaurantId }],
    });
    const calls = mockServer({
      '/v1/trabajo/employer/companies': [mine(null), mine(place)],
      [`/v1/trabajo/employer/companies/${COMPANY.id}/restaurant`]: [null],
    });
    await renderRouter(routes(), {
      initialUrl: `/trabajo/empresas?restaurante=${place}&nombre=Can%20Segre`,
    });
    expect(await screen.findByText(/Toca la empresa que es «Can Segre»/)).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: /Can Segre/ }));
    expect(await screen.findByText('Enlazada')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/restaurant'))?.body).toEqual({
      restaurantId: place,
    });
  });

  test('una empresa enlazada con otro local no se cambia sin confirmarlo (R4B-07)', async () => {
    const place = id('004a1');
    const mine = (restaurantId: string) => ({
      companies: [{ ...COMPANY, description: '', role: 'propietario', restaurantId }],
    });
    const calls = mockServer({
      '/v1/trabajo/employer/companies': [mine(id('004a2')), mine(place)],
      [`/v1/trabajo/employer/companies/${COMPANY.id}/restaurant`]: [null],
    });
    await renderRouter(routes(), {
      initialUrl: `/trabajo/empresas?restaurante=${place}&nombre=Can%20Segre`,
    });
    await fireEvent.press(await screen.findByRole('button', { name: /Can Segre/ }));
    expect(await screen.findByText(/está enlazada con otro restaurante/)).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/restaurant'))).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Cambiar de restaurante' }));
    expect(await screen.findByText('Enlazada')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/restaurant'))?.body).toEqual({
      restaurantId: place,
    });
  });
});

describe('CV en PDF y cartas de presentación (TRA-02)', () => {
  const LETTER = { id: id('00e01'), title: 'Hostelería', text: 'Llevo cinco años en sala.' };

  test('al inscribirse se elige una carta guardada y se envía su texto', async () => {
    const calls = mockServer({
      [JOB_PATH]: [
        { ...JOB, questions: [] },
        { ...JOB, questions: [], applied: 'enviada' },
      ],
      [`${JOB_PATH}/applications`]: [application({ status: 'enviada' })],
      '/v1/trabajo/profile': [{ profile: PROFILE }],
      '/v1/trabajo/letters': [{ letters: [LETTER] }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${CARD.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Inscribirme' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Hostelería' }));
    expect(screen.getByDisplayValue('Llevo cinco años en sala.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar candidatura' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/applications'))?.body).toMatchObject({
        coverLetter: 'Llevo cinco años en sala.',
      }),
    );
  });

  test('las cartas se guardan con nombre y borrar una pide confirmación', async () => {
    const calls = mockServer({
      '/v1/trabajo/letters': [{ letters: [] }, LETTER, { letters: [LETTER] }],
      [`/v1/trabajo/letters/${LETTER.id}`]: [null],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/cartas' });
    expect(await screen.findByText('Aún no tienes cartas')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Nueva carta' }));
    await fireEvent.changeText(await screen.findByLabelText('Nombre de la carta'), 'Hostelería');
    await fireEvent.changeText(screen.getByLabelText('Texto'), 'Llevo cinco años en sala.');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar carta' }));
    expect(await screen.findByText('Llevo cinco años en sala.')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({
      title: 'Hostelería',
      text: 'Llevo cinco años en sala.',
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar la carta Hostelería' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eliminar' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/trabajo/letters/${LETTER.id}`)).toBe(true),
    );
  });

  test('el perfil guardado ofrece descargar el CV, que se entrega por la hoja de compartir', async () => {
    const calls = mockServer({
      '/v1/trabajo/profile': [{ profile: PROFILE }],
      '/v1/trabajo/profile/cv': [{ fileName: 'cv-marta-soler.pdf', base64: 'JVBERi0xLjQK' }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/perfil' });
    await fireEvent.press(await screen.findByText('Descargar mi CV en PDF'));
    await waitFor(() =>
      expect(Sharing.shareAsync).toHaveBeenCalledWith(
        expect.stringContaining('cv-marta-soler.pdf'),
        { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
      ),
    );
    expect(calls.find((c) => c.path === '/v1/trabajo/profile/cv')?.query).toBe('?lang=es');
    expect(screen.getByText('Cartas de presentación')).toBeTruthy();
  });
});

describe('Invitaciones a una empresa (SEG-36)', () => {
  test('la invitación sale en Mis empresas y se acepta desde ahí', async () => {
    const invited = { ...COMPANY, description: '', role: 'gestor', restaurantId: null };
    const calls = mockServer({
      '/v1/trabajo/employer/companies': [{ companies: [] }, { companies: [invited] }],
      '/v1/trabajo/employer/invitations': [{ companies: [invited] }, { companies: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/empresas' });
    expect(await screen.findByText('Invitaciones')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: `Aceptar la invitación de ${COMPANY.name}` }),
    );
    await waitFor(() => expect(screen.queryByText('Invitaciones')).toBeNull());
    expect(calls.map((c) => c.path)).toContain(`/v1/trabajo/employer/invitations/${COMPANY.id}`);
  });
});

describe('Acceso seguro de empresa (EMP-09)', () => {
  test('sin passkey, crear una empresa explica que hace falta y lleva a crearla', async () => {
    mockServer({
      '/v1/trabajo/employer/companies': [{ companies: [] }, serverFailure(403, 'PASSKEY_REQUIRED')],
      '/v1/trabajo/profile': [{ profile: PROFILE }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/empresas' });
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Nueva empresa' })).at(-1)!,
    );
    await fireEvent.changeText(await screen.findByLabelText('Nombre de la empresa'), 'Taverna');
    await fireEvent.changeText(screen.getByLabelText('Ciudad'), 'Lleida');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear empresa' }));
    expect(await screen.findByText('Hace falta una passkey')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Crear passkey' })).toBeTruthy();
  });
});
