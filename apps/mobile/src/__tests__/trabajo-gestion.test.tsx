import type { Applicant, JobCard, Notice, WorkContract } from '@lumen/contracts';
import { noticeTarget, noticeText } from '@/center/text';
import { dayFromToday } from '@/shell/calendarDay';
import { i18n } from '@/shell/i18n';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, serverFailure, signedIn } from '@/testing/router';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const COMPANY = {
  id: id('005a1'),
  name: 'Can Segre',
  sector: 'hosteleria' as const,
  city: 'Lleida',
  verified: true,
  responseHours: null,
};
const OFFER: JobCard = {
  id: id('005b1'),
  title: 'Camarera de sala',
  company: COMPANY,
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'indefinido',
  shiftDate: null,
  salary: { minCents: 1_950_000, maxCents: 1_950_000, period: 'anual', agreement: 'Hostelería' },
  publishedAt: '2026-12-20T10:00:00.000Z',
  applicants: 1,
  applied: null,
  open: true,
};
const JOB = { ...OFFER, description: 'Sala de 60 comensales.', skills: [], questions: [] };
const CONTRACT: WorkContract = {
  id: id('005f7'),
  side: 'trabajador',
  jobTitle: 'Refuerzo de sala',
  companyId: COMPANY.id,
  companyName: 'Can Segre',
  workerName: 'Marta Soler',
  payCents: 1100,
  period: 'hora',
  agreement: 'Hostelería',
  hours: 5,
  totalCents: 5500,
  startsOn: dayFromToday(3),
  terms: 'De 20:00 a 01:00.',
  companySignedAt: '2026-12-21T10:00:00.000Z',
  workerSignedAt: null,
  paidAt: null,
  myRating: null,
};
const APPLICANT: Applicant = {
  id: id('005d1'),
  status: 'enviada',
  createdAt: '2026-12-21T10:00:00.000Z',
  profile: {
    name: 'Marta Soler',
    headline: 'Cinco años de sala',
    about: 'Me gusta el trato con la gente.',
    province: 'lleida',
    experience: [
      { role: 'Camarera', company: 'Bar Central', fromYear: 2021, toYear: null },
      { role: 'Ayudante', company: 'Can Vell', fromYear: 2018, toYear: 2021 },
    ],
    education: [{ title: 'Grado medio', school: 'Institut Torre', fromYear: 2016, toYear: 2018 }],
    skills: [],
    languages: [{ name: 'Inglés', level: 'avanzado' }],
    availability: 'inmediata',
    openToWork: true,
  },
  coverLetter: '',
  answers: [],
  rating: null,
  chatWith: null,
  contracted: false,
};
const MINE = '/v1/trabajo/employer/companies';
const PANEL = `${MINE}/${COMPANY.id}`;
const APPLICANTS = `/v1/trabajo/employer/jobs/${OFFER.id}/applicants`;
const JOB_PATH = `/v1/trabajo/jobs/${OFFER.id}`;
const mine = (role: 'propietario' | 'gestor' | 'empleado') => ({
  companies: [{ ...COMPANY, description: '', restaurantId: null, role }],
});

beforeEach(() => signedIn());

describe('Contratos (TRA-26, TRA-27, TRA-28)', () => {
  test('la persona puede rechazar un contrato sin firmar, con confirmación', async () => {
    const calls = mockServer({
      '/v1/trabajo/applications': [{ applications: [] }, { applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [CONTRACT] },
        {
          contracts: [
            { ...CONTRACT, cancelled: { at: '2026-12-22T10:00:00.000Z', by: 'trabajador' } },
          ],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Revisar y firmar/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar contrato' }));
    const cancelled = () => calls.some((c) => c.path.endsWith('/cancellation'));
    expect(cancelled()).toBe(false);
    await fireEvent.press(await screen.findByRole('button', { name: 'Rechazar contrato' }));
    expect(await screen.findByText('Rechazado')).toBeTruthy();
    expect(cancelled()).toBe(true);
    expect(screen.queryByRole('button', { name: /^Revisar y firmar/ })).toBeNull();
  });

  test('un turno firmado que aún no ha llegado se puede releer, pero no valorar', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [{ ...CONTRACT, workerSignedAt: '2026-12-22T10:00:00.000Z' }] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    await fireEvent.press(
      await screen.findByRole('button', {
        name: 'Ver el contrato de Refuerzo de sala con Can Segre',
      }),
    );
    expect(await screen.findByText('De 20:00 a 01:00.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Firmar contrato' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rechazar contrato' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Valorar a Can Segre' })).toBeNull();
  });

  test('si los contratos no cargan se dice, en vez de parecer que no hay', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }, { applications: [] }],
      '/v1/trabajo/contracts': [serverFailure(500, 'INTERNAL'), { contracts: [CONTRACT] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    expect(await screen.findByText('No se han podido cargar los contratos.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Pendiente de firma')).toBeTruthy();
  });

  test('la empresa no puede pagar antes del día del turno ni un pago que ya está en curso', async () => {
    const signed = {
      ...CONTRACT,
      side: 'empresa' as const,
      workerSignedAt: '2026-12-22T10:00:00.000Z',
    };
    mockServer({
      [MINE]: [mine('propietario')],
      [`${PANEL}/jobs`]: [{ jobs: [] }],
      [`${PANEL}/contracts`]: [
        {
          contracts: [
            signed,
            { ...signed, id: id('005f8'), startsOn: dayFromToday(0), paying: true },
          ],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect(await screen.findByText(/^Se podrá pagar desde el /)).toBeTruthy();
    expect(screen.getByText('Pago en curso')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pagar / })).toBeNull();
  });
});

describe('Candidatos (TRA-12)', () => {
  const open = async (applicant: Applicant, after: Applicant = applicant) => {
    const calls = mockServer({
      [APPLICANTS]: [{ applicants: [applicant] }, { applicants: [after] }],
      [JOB_PATH]: [JOB],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/candidatos/${OFFER.id}` });
    await screen.findByText('Marta Soler');
    return calls;
  };

  test('el perfil completo se despliega con toda la experiencia, la formación y los idiomas', async () => {
    await open(APPLICANT);
    expect(screen.queryByText('Inglés: Avanzado')).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Ver el perfil completo de Marta Soler' }),
    );
    expect(await screen.findByText('Inglés: Avanzado')).toBeTruthy();
    expect(screen.getByText('Me gusta el trato con la gente.')).toBeTruthy();
    expect(screen.getByText('Ayudante, Can Vell · 2018 – 2021')).toBeTruthy();
    expect(screen.getByText('Grado medio, Institut Torre · 2016 – 2018')).toBeTruthy();
  });

  test('descartar pide confirmación', async () => {
    const calls = await open(APPLICANT, { ...APPLICANT, status: 'descartada' });
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar: Marta Soler' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(await screen.findByRole('button', { name: 'Descartar a Marta Soler' }));
    expect(await screen.findByText('Descartada')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ status: 'descartada' });
  });

  test('a quien ya ha firmado no se le mueve de estado', async () => {
    await open({ ...APPLICANT, status: 'finalista', contracted: true, hired: true });
    expect(screen.getByText('Contratado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Descartar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Enviar contrato/ })).toBeNull();
  });
});

describe('Publicar (TRA-16, TRA-24, TRA-33)', () => {
  const fill = async (day: string, pay: string) => {
    await fireEvent.changeText(await screen.findByLabelText('Puesto'), 'Refuerzo de barra');
    await fireEvent.changeText(screen.getByLabelText('Descripción'), 'Barra y terraza.');
    await fireEvent.press(screen.getByRole('button', { name: 'Turno suelto' }));
    await fireEvent.changeText(await screen.findByLabelText('Día del turno'), day);
    await fireEvent.changeText(screen.getByLabelText('Bruto por hora (€)'), pay);
    await fireEvent.changeText(screen.getByLabelText('Convenio aplicable'), 'Hostelería');
  };
  const typed = (day: string) => day.split('-').reverse().join('');

  test('un turno exige un día que no haya pasado y el salario mínimo, y siempre es por horas', async () => {
    const calls = mockServer({ [MINE]: [mine('gestor')], [`${PANEL}/jobs`]: [JOB] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    await fill(typed(dayFromToday(-1)), '3');
    expect(screen.queryByRole('button', { name: 'Media jornada' })).toBeNull();
    expect(screen.getByText('Elige un día de hoy en adelante')).toBeTruthy();
    expect(screen.getByText(/^Como mínimo .*el salario mínimo$/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar oferta' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fill(typed(dayFromToday(2)), '12,50');
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar oferta' }));
    await waitFor(() => expect(calls.some((c) => c.body)).toBe(true));
    expect(calls.find((c) => c.body)?.body).toMatchObject({
      schedule: 'horas',
      contract: 'turno',
      shiftDate: dayFromToday(2),
      salary: { minCents: 1250, maxCents: 1250, period: 'hora' },
    });
  });

  test('si el texto pide dinero o datos, dice por qué no se publica', async () => {
    mockServer({
      [MINE]: [mine('gestor')],
      [`${PANEL}/jobs`]: [serverFailure(422, 'CONTENT_REJECTED')],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    await fill(typed(dayFromToday(1)), '12');
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar oferta' }));
    expect(await screen.findByText('No se puede publicar')).toBeTruthy();
  });

  test('un empleado no ve el formulario de publicar', async () => {
    mockServer({ [MINE]: [mine('empleado')] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    await waitFor(() => expect(screen.queryByLabelText('Puesto')).toBeNull());
  });
});

describe('Equipo (EMP-01)', () => {
  test('un empleado ve las ofertas de su empresa y puede salir de ella', async () => {
    const calls = mockServer({
      [MINE]: [mine('empleado')],
      [`${PANEL}/jobs`]: [{ jobs: [{ ...OFFER, open: false, underReview: true }] }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect(await screen.findByText('Camarera de sala')).toBeTruthy();
    expect(screen.getByText('En revisión')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publicar oferta' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de la empresa' }));
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Salir de la empresa' })).at(-1)!,
    );
    await waitFor(() =>
      expect(calls.some((c) => c.path === `${PANEL}/members/${TEST_ACCOUNT.id}`)).toBe(true),
    );
  });

  test('una invitación pendiente se cancela, y con el equipo lleno se dice', async () => {
    const members = [
      { accountId: TEST_ACCOUNT.id, name: 'Laia Giró', role: 'propietario' },
      { accountId: id('00201'), name: 'polvidal', role: 'gestor', pending: true },
    ];
    mockServer({
      [`${PANEL}/members`]: [{ members }, serverFailure(409, 'LIMIT_REACHED')],
      [MINE]: [mine('propietario')],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/equipo` });
    expect(
      await screen.findByRole('button', { name: 'Cancelar la invitación de polvidal' }),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Usuario de LUMEN'), 'martasoler');
    await fireEvent.press(screen.getByRole('button', { name: 'Invitar al equipo' }));
    expect(await screen.findByText('El equipo está completo')).toBeTruthy();
  });
});

describe('Buscar e inscribirse (TRA-05, TRA-10)', () => {
  test('los filtros de provincia, contrato y sueldo van a la búsqueda y se quitan de una vez', async () => {
    const calls = mockServer({
      '/v1/trabajo/jobs': [{ jobs: [OFFER] }, { jobs: [OFFER] }, { jobs: [OFFER] }],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Filtros' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Lleida' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Indefinido' }));
    await fireEvent.changeText(screen.getByLabelText('Desde (€ brutos al año)'), '18.000');
    await fireEvent.press(screen.getByRole('button', { name: 'Ver ofertas' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Filtros (3)' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar filtros' }));
    expect(await screen.findByRole('button', { name: 'Filtros' })).toBeTruthy();
    const queries = calls.filter((c) => c.path === '/v1/trabajo/jobs').map((c) => c.query);
    expect(queries[1]).toContain('province=lleida');
    expect(queries[1]).toContain('contract=indefinido');
    expect(queries[1]).toContain('minSalaryCents=1800000');
    expect(queries[2]).toBeUndefined();
  });

  test.each([
    ['JOB_CLOSED', 'Esta oferta acaba de cerrarse y ya no admite candidaturas.'],
    ['PROFILE_REQUIRED', 'Falta tu perfil profesional'],
  ])('al inscribirse, %s se explica', async (code, text) => {
    mockServer({
      [JOB_PATH]: [{ ...JOB, shiftDate: dayFromToday(1) }],
      '/v1/trabajo/profile': [{ profile: APPLICANT.profile }],
      [`${JOB_PATH}/applications`]: [serverFailure(409, code)],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${OFFER.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Inscribirme' }));
    expect(await screen.findByText('Día del turno: Mañana')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar candidatura' }));
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe('Avisos de Trabajo en el centro (TRV-04)', () => {
  const notice = (change: Partial<Notice>): Notice => ({
    id: 'aviso',
    topic: 'trabajo',
    kind: 'trabajo.contract',
    ref: COMPANY.id,
    detail: null,
    actors: [],
    others: 0,
    at: '2026-12-21T10:00:00.000Z',
    ...change,
  });

  test.each<[Partial<Notice>, string, unknown]>([
    [{ kind: 'trabajo.contract' }, 'Tienes un contrato por firmar', '/trabajo/candidaturas'],
    [
      { kind: 'trabajo.signed', detail: 'firmado' },
      'Han firmado tu contrato',
      { pathname: '/trabajo/empresas/[id]', params: { id: COMPANY.id } },
    ],
    [
      { kind: 'trabajo.signed', detail: 'rechazado', ref: null },
      'Han rechazado tu contrato',
      '/trabajo/empresas',
    ],
    [
      { kind: 'trabajo.invitation', detail: 'Can Segre' },
      'Can Segre te invita a su equipo',
      '/trabajo/empresas',
    ],
    [
      { kind: 'trabajo.applicants', others: 3 },
      'Tienes 3 candidaturas nuevas',
      { pathname: '/trabajo/candidatos/[id]', params: { id: COMPANY.id } },
    ],
  ])('%j', (change, title, target) => {
    expect(noticeText(notice(change), i18n.t, String).title).toBe(title);
    expect(noticeTarget(notice(change))).toEqual(target);
  });
});
