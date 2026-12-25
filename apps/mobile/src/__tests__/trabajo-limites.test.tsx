import type { Applicant, Job, WorkContract } from '@lumen/contracts';
import { dayFromToday } from '@/shell/calendarDay';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import {
  TEST_ACCOUNT,
  TEST_TOKENS,
  mockServer,
  routes,
  serverFailure,
  signedIn,
} from '@/testing/router';
import { useSession } from '@/state/session';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const COMPANY = {
  id: id('005a1'),
  name: 'Can Segre',
  sector: 'hosteleria' as const,
  city: 'Lleida',
  verified: true,
  responseHours: null,
};
const JOB: Job = {
  id: id('005b1'),
  title: 'Refuerzo de barra',
  company: COMPANY,
  category: 'hosteleria',
  province: 'lleida',
  schedule: 'completa',
  contract: 'indefinido',
  shiftDate: null,
  salary: { minCents: 1_950_000, maxCents: 2_150_000, period: 'anual', agreement: 'Hostelería' },
  publishedAt: '2026-12-20T10:00:00.000Z',
  applicants: 1,
  applied: null,
  open: true,
  description: 'Barra y terraza.',
  skills: [],
  questions: [],
};
const { description: _d, skills: _s, questions: _q, ...CARD } = JOB;
const CONTRACT: WorkContract = {
  id: id('005f7'),
  side: 'empresa',
  jobTitle: 'Refuerzo de barra',
  companyId: COMPANY.id,
  companyName: 'Can Segre',
  workerName: 'Marta Soler',
  payCents: 1100,
  period: 'hora',
  agreement: 'Hostelería',
  hours: 5,
  totalCents: 5500,
  startsOn: dayFromToday(0),
  terms: '',
  companySignedAt: '2026-12-21T10:00:00.000Z',
  workerSignedAt: '2026-12-22T10:00:00.000Z',
  paidAt: null,
  myRating: null,
};
const APPLICANT: Applicant = {
  id: id('005d1'),
  status: 'finalista',
  createdAt: '2026-12-21T10:00:00.000Z',
  profile: {
    name: 'Marta Soler',
    headline: 'Cinco años de sala',
    about: '',
    province: 'lleida',
    experience: [],
    education: [],
    skills: [],
    languages: [],
    availability: 'inmediata',
    openToWork: true,
  },
  coverLetter: '',
  answers: [],
  rating: null,
  chatWith: id('00201'),
  contracted: false,
};
const MINE = '/v1/trabajo/employer/companies';
const PANEL = `${MINE}/${COMPANY.id}`;
const JOB_PATH = `/v1/trabajo/jobs/${JOB.id}`;
const PAYMENT = `/v1/trabajo/employer/contracts/${CONTRACT.id}/payment`;
const mine = (role: 'propietario' | 'gestor' | 'empleado') => ({
  companies: [{ ...COMPANY, description: '', restaurantId: null, role }],
});
/** `mockServer` no apunta el método: aquí importa, porque aceptar y rechazar van a la misma ruta. */
const sent = (path: string) =>
  jest
    .mocked(global.fetch)
    .mock.calls.filter(([url]) => new URL(String(url)).pathname === path)
    .map(([, init]) => init?.method ?? 'GET');
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
/** El botón de confirmar repite el nombre del que abre la hoja: es el último. */
const confirm = async (name: string) => {
  await waitFor(() => expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0));
  await fireEvent.press(screen.getAllByRole('button', { name }).at(-1)!);
};

beforeEach(() => signedIn());

describe('Pagar y firmar (TRA-26, TRA-27)', () => {
  test('si el pago falla se dice por qué, y repetirlo manda la misma clave', async () => {
    const calls = mockServer({
      [MINE]: [mine('gestor')],
      [`${PANEL}/jobs`]: [{ jobs: [] }, { jobs: [] }],
      [`${PANEL}/contracts`]: [{ contracts: [CONTRACT] }, { contracts: [CONTRACT] }],
      [PAYMENT]: [serverFailure(409, 'INSUFFICIENT_FUNDS'), CONTRACT],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    await press(/^Pagar 55,00/);
    // A quién va el dinero se lee antes de confirmar.
    expect(await screen.findByText('Marta Soler')).toBeTruthy();
    await press('Pagar');
    expect(await screen.findByText('No tienes saldo suficiente.')).toBeTruthy();
    // Se cierra, se vuelve a abrir y se repite: es la misma operación.
    await press('Cancelar');
    await press(/^Pagar 55,00/);
    await press('Pagar');
    const keys = () =>
      calls
        .filter((c) => c.path === PAYMENT)
        .map((c) => (c.body as { idempotencyKey: string }).idempotencyKey);
    await waitFor(() => expect(keys()).toHaveLength(2));
    expect(keys()[1]).toBe(keys()[0]);
  });

  test('quien trabajó no puede pagarse, y la empresa no puede firmar por la persona', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [{ contracts: [{ ...CONTRACT, side: 'trabajador' }] }],
    });
    const worker = await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    expect(await screen.findByText('Firmado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pagar/ })).toBeNull();
    await worker.unmount();

    mockServer({
      [MINE]: [mine('gestor')],
      [`${PANEL}/jobs`]: [{ jobs: [] }],
      [`${PANEL}/contracts`]: [{ contracts: [{ ...CONTRACT, workerSignedAt: null }] }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    await press('Ver el contrato de Refuerzo de barra con Marta Soler');
    expect(await button('Anular contrato')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Firmar contrato' })).toBeNull();
  });

  test('si firmar falla, se dice', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        { contracts: [{ ...CONTRACT, side: 'trabajador', workerSignedAt: null }] },
      ],
      [`/v1/trabajo/contracts/${CONTRACT.id}/signature`]: [serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/candidaturas' });
    await press(/^Revisar y firmar/);
    await press('Firmar contrato');
    expect(await screen.findByText('Algo ha ido mal. Inténtalo de nuevo.')).toBeTruthy();
  });
});

describe('Candidatos y contrato (TRA-12, TRA-14, TRA-26)', () => {
  const open = async (applicant: Applicant, job: Job = JOB, failure?: unknown) => {
    const calls = mockServer({
      [`/v1/trabajo/employer/jobs/${JOB.id}/applicants`]: [{ applicants: [applicant] }],
      [JOB_PATH]: [job],
      ...(failure
        ? { [`/v1/trabajo/employer/applications/${applicant.id}/status`]: [failure] }
        : {}),
    });
    const { getPathnameWithParams } = await renderRouter(routes(), {
      initialUrl: `/trabajo/candidatos/${JOB.id}`,
    });
    await screen.findByText('Marta Soler');
    await screen.findByText('Refuerzo de barra');
    return { calls, path: getPathnameWithParams };
  };

  test('el chat con una candidata se abre en modo Trabajo', async () => {
    const { path } = await open(APPLICANT);
    await press('Escribir a Marta Soler');
    await waitFor(() => expect(path()).toBe(`/mensajes/${APPLICANT.chatWith}?modo=work`));
  });

  test('si mover de estado falla, se dice', async () => {
    await open({ ...APPLICANT, status: 'vista' }, JOB, serverFailure(500, 'INTERNAL'));
    await press('Marcar finalista: Marta Soler');
    expect(await screen.findByText('Algo ha ido mal. Inténtalo de nuevo.')).toBeTruthy();
  });

  test('con el contrato enviado no se ofrece otro, y descartar avisa de que se anula', async () => {
    await open({ ...APPLICANT, contracted: true });
    expect(screen.queryByRole('button', { name: /^Enviar contrato/ })).toBeNull();
    await press('Descartar: Marta Soler');
    expect(await screen.findByText(/el contrato enviado se anulará/)).toBeTruthy();
  });

  test('el total del turno sale de la cifra baja de la banda, que es la que se paga', async () => {
    await open(APPLICANT, {
      ...JOB,
      contract: 'turno',
      schedule: 'horas',
      shiftDate: dayFromToday(1),
      salary: { minCents: 1100, maxCents: 1300, period: 'hora', agreement: 'Hostelería' },
    });
    await press('Enviar contrato a Marta Soler');
    await fireEvent.changeText(await screen.findByLabelText('Horas'), '5');
    expect(await screen.findByText(/^5 horas · 55,00\s€ brutos$/)).toBeTruthy();
  });

  test('un contrato fijo no se envía con una fecha pasada', async () => {
    const { calls } = await open(APPLICANT);
    await press('Enviar contrato a Marta Soler');
    const type = async (day: string) =>
      fireEvent.changeText(
        await screen.findByLabelText('Empieza'),
        day.split('-').reverse().join(''),
      );
    await type(dayFromToday(-1));
    expect(screen.getByText('Elige un día de hoy a un año')).toBeTruthy();
    await press('Enviar contrato');
    expect(calls.some((c) => c.body)).toBe(false);
    await type(dayFromToday(0));
    await press('Enviar contrato');
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        startsOn: dayFromToday(0),
        hours: null,
        terms: '',
      }),
    );
  });
});

describe('Publicar (TRA-24, TRA-33)', () => {
  const fill = async (day: string, pay: string) => {
    await fireEvent.changeText(await screen.findByLabelText('Puesto'), 'Refuerzo de barra');
    await fireEvent.changeText(screen.getByLabelText('Descripción'), 'Barra y terraza.');
    await fireEvent.press(screen.getByRole('button', { name: 'Turno suelto' }));
    await fireEvent.changeText(
      await screen.findByLabelText('Día del turno'),
      day.split('-').reverse().join(''),
    );
    await fireEvent.changeText(screen.getByLabelText('Bruto por hora (€)'), pay);
    await fireEvent.changeText(screen.getByLabelText('Convenio aplicable'), 'Hostelería');
  };
  const start = async () => {
    const calls = mockServer({ [MINE]: [mine('gestor')], [`${PANEL}/jobs`]: [JOB] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/publicar` });
    return calls;
  };

  // Un fallo cada vez: con los dos juntos, basta uno para que el botón no envíe.
  test.each([
    ['solo el sueldo es bajo', () => dayFromToday(2), '3'],
    ['solo el día ha pasado', () => dayFromToday(-1), '15'],
  ])('no publica si %s', async (_name, day, pay) => {
    const calls = await start();
    await fill(day(), pay);
    await press('Publicar oferta');
    expect(calls.some((c) => c.body)).toBe(false);
  });

  describe('a final de año', () => {
    beforeEach(() => {
      // Solo la fecha: con los temporizadores de verdad, las esperas siguen funcionando.
      jest.useFakeTimers({
        now: new Date('2026-12-30T12:00:00'),
        advanceTimers: true,
      });
      const later = '2027-12-31T00:00:00.000Z';
      useSession.setState({
        tokens: { ...TEST_TOKENS, accessExpiresAt: later, refreshExpiresAt: later },
      });
    });
    afterEach(() => jest.useRealTimers());

    test('el mínimo es el del año del turno, no el del día en que se publica', async () => {
      await start();
      await fill('2026-12-31', '7,40');
      expect(screen.queryByText(/^Como mínimo/)).toBeNull();
      await fill('2027-01-02', '7,40');
      expect(screen.getByText(/^Como mínimo 7,61/)).toBeTruthy();
    });
  });
});

describe('Panel y equipo (EMP-01)', () => {
  const TEAM = `${PANEL}/members`;
  const members = [
    { accountId: id('00300'), name: 'Laia Giró', role: 'propietario' },
    { accountId: TEST_ACCOUNT.id, name: 'Marta Soler', role: 'gestor' },
    { accountId: id('00201'), name: '@polvidal', role: 'gestor', pending: true },
  ];

  test('cerrar una oferta pide confirmación y llega al servidor', async () => {
    mockServer({
      [MINE]: [mine('gestor')],
      [`${PANEL}/jobs`]: [{ jobs: [CARD] }, { jobs: [{ ...CARD, open: false }] }],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    await press('Cerrar la oferta Refuerzo de barra');
    const closing = `/v1/trabajo/employer/jobs/${JOB.id}/closing`;
    expect(sent(closing)).toEqual([]);
    await confirm('Cerrar la oferta Refuerzo de barra');
    expect(await screen.findByText('Cerrada')).toBeTruthy();
    expect(sent(closing)).toEqual(['POST']);
  });

  test('un gestor puede salir de la empresa; la dueña no', async () => {
    mockServer({ [MINE]: [mine('gestor')], [`${PANEL}/jobs`]: [{ jobs: [] }] });
    const manager = await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect(await button('Salir de la empresa')).toBeTruthy();
    await manager.unmount();
    mockServer({ [MINE]: [mine('propietario')], [`${PANEL}/jobs`]: [{ jobs: [] }] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}` });
    expect(await screen.findByText('Equipo')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Salir de la empresa' })).toBeNull();
  });

  test('un gestor ve el equipo sin poder invitar ni quitar a nadie', async () => {
    mockServer({ [TEAM]: [{ members }], [MINE]: [mine('gestor')] });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/equipo` });
    expect(await screen.findByText('Laia Giró')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Quitar|Cancelar)/ })).toBeNull();
    expect(screen.queryByLabelText('Usuario de LUMEN')).toBeNull();
  });

  test('cancelar una invitación lo explica y la borra; invitar a quien ya está, también', async () => {
    mockServer({
      [TEAM]: [{ members }, serverFailure(409, 'CONFLICT'), { members: members.slice(0, 2) }],
      [MINE]: [mine('propietario'), mine('propietario')],
    });
    await renderRouter(routes(), { initialUrl: `/trabajo/empresas/${COMPANY.id}/equipo` });
    await fireEvent.changeText(await screen.findByLabelText('Usuario de LUMEN'), 'polvidal');
    await press('Invitar al equipo');
    expect(await screen.findByText('Ya está en el equipo o invitada')).toBeTruthy();
    await press('Cancelar la invitación de @polvidal');
    expect(await screen.findByText(/^Ya no podrá aceptarla/)).toBeTruthy();
    await confirm('Cancelar la invitación de @polvidal');
    await waitFor(() => expect(screen.queryByText('@polvidal')).toBeNull());
    expect(sent(`${TEAM}/${members[2]!.accountId}`)).toEqual(['DELETE']);
  });

  test.each([
    ['Aceptar', 'POST'],
    ['Rechazar', 'DELETE'],
  ])('«%s» una invitación manda %s', async (label, method) => {
    const path = `/v1/trabajo/employer/invitations/${COMPANY.id}`;
    mockServer({
      '/v1/trabajo/employer/invitations': [mine('gestor'), { companies: [] }],
      [MINE]: [{ companies: [] }, { companies: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo/empresas' });
    await press(new RegExp(`^${label}`));
    await waitFor(() => expect(sent(path)).toEqual([method]));
  });
});

describe('Buscar (TRA-05, TRA-13, NUC-06)', () => {
  const LIST = '/v1/trabajo/jobs';
  const start = async () => {
    const page = { jobs: [CARD] };
    const calls = mockServer({
      [LIST]: [page, page, page, page, page],
      '/v1/trabajo/jobs/recommended': [{ jobs: [] }],
      '/v1/trabajo/alerts': [{ id: id('005e1'), query: {}, fresh: 0 }],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    await button('Filtros');
    return () => calls.filter((c) => c.path === LIST).at(-1)?.query;
  };

  test('un sueldo anual no se manda si se buscan turnos, y se conserva al reabrir los filtros', async () => {
    const query = await start();
    await press('Filtros');
    await fireEvent.changeText(await screen.findByLabelText('Desde (€ brutos al año)'), '18.000');
    await press('Ver ofertas');
    await waitFor(() => expect(query()).toBe('?minSalaryCents=1800000'));
    await press('Filtros (1)');
    expect((await screen.findByLabelText('Desde (€ brutos al año)')).props.value).toBe('18000');
    await press('Turno suelto');
    await press('Ver ofertas');
    await waitFor(() => expect(query()).toBe('?contract=turno'));
  });

  test('al quitar «Por horas» el día deja de filtrar', async () => {
    const query = await start();
    await press('Por horas');
    await press('Turnos del día: Mañana');
    await waitFor(() => expect(query()).toBe(`?schedule=horas&shiftDate=${dayFromToday(1)}`));
    await press('Por horas');
    await waitFor(() => expect(query()).toBeUndefined());
  });

  test('cambiar la búsqueda deja crear otra alerta', async () => {
    await start();
    await press('Por horas');
    await press('Crear alerta');
    expect(await button('Alerta creada')).toBeTruthy();
    await press('Hostelería');
    expect(await button('Crear alerta')).toBeTruthy();
  });

  test('sin la edad verificada se explica y se lleva a verificarla', async () => {
    mockServer({
      [LIST]: [serverFailure(403, 'FORBIDDEN')],
      '/v1/trabajo/jobs/recommended': [serverFailure(403, 'FORBIDDEN')],
    });
    await renderRouter(routes(), { initialUrl: '/trabajo' });
    expect(await screen.findByText(/^Trabajo es solo para personas adultas/)).toBeTruthy();
  });
});

describe('Ficha de la oferta según quién mira (TRA-10, TRA-36)', () => {
  const PROFILE = '/v1/trabajo/profile';
  const show = async (job: Job, more: Record<string, unknown[]> = {}) => {
    mockServer({ [JOB_PATH]: [job], ...more });
    await renderRouter(routes(), { initialUrl: `/trabajo/oferta/${JOB.id}` });
    await screen.findByText('Refuerzo de barra');
  };

  test('quien gestiona la empresa va al panel en vez de inscribirse, y ve por qué está en revisión', async () => {
    await show({ ...JOB, open: false, underReview: true }, { [MINE]: [mine('gestor')] });
    expect(await button('Panel de empresa')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Inscribirme' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Denunciar oferta' })).toBeNull();
    expect(screen.getByText(/^Varias personas la han denunciado/)).toBeTruthy();
  });

  test('en una oferta cerrada, «Inscribirme» no hace nada', async () => {
    await show({ ...JOB, open: false }, { [PROFILE]: [{ profile: APPLICANT.profile }] });
    await press('Inscribirme');
    expect(sent(PROFILE)).toEqual([]);
  });

  test('si el perfil no carga, no dice que falte: deja inscribirse', async () => {
    await show(JOB, { [PROFILE]: [serverFailure(500, 'INTERNAL')] });
    await press('Inscribirme');
    expect(await button('Enviar candidatura')).toBeTruthy();
    expect(screen.queryByText('Falta tu perfil profesional')).toBeNull();
  });
});
