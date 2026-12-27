/** Buscar trabajo por primera vez y lo que la empresa mira a diario (ronda 8, D-246). */
import type { Application, MyCompany } from '@lumen/contracts';
import { noticeText } from '@/center/text';
import { useRecentSearches } from '@/pillars/trabajo/recentSearches';
import { i18n } from '@/shell/i18n';
import { useSession } from '@/state/session';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, signedIn } from '@/testing/router';
import { CARD, COMPANY, JOB, button, id, press } from '@/testing/trabajoForms';

const JOBS = '/v1/trabajo/jobs';
const RECOMMENDED = `${JOBS}/recommended`;
const open = (initialUrl: string) => renderRouter(routes(), { initialUrl });
const search = async (text: string) =>
  fireEvent.changeText(await screen.findByLabelText(/^Buscar/), text);

beforeEach(async () => {
  await i18n.changeLanguage('es');
  signedIn();
  useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
  useRecentSearches.getState().clear();
});

describe('Primera vez en Trabajo', () => {
  test('sin perfil no se recomienda a ciegas: se dice para qué crearlo', async () => {
    mockServer({
      [JOBS]: [{ jobs: [CARD] }],
      [RECOMMENDED]: [{ jobs: [CARD], needsProfile: true }],
    });
    await open('/trabajo');
    expect(await screen.findByText(/Crea tu perfil profesional y te enseñaremos/)).toBeTruthy();
    expect(screen.getAllByText(CARD.title)).toHaveLength(1);
    expect(await button('Crear perfil')).toBeTruthy();
  });

  test('si nada encaja con el perfil, se dice, y no que ya está inscrito en todo', async () => {
    mockServer({ [JOBS]: [{ jobs: [CARD] }], [RECOMMENDED]: [{ jobs: [], noMatch: true }] });
    await open('/trabajo');
    expect(await screen.findByText(/no hay ofertas que encajen con tu perfil/)).toBeTruthy();
    expect(screen.queryByText(/Ya te has inscrito en todas/)).toBeNull();
  });

  test('sin resultados, dice qué quitar y cuántas saldrían', async () => {
    const calls = mockServer({
      [RECOMMENDED]: [{ jobs: [] }],
      [JOBS]: [
        { jobs: [CARD] },
        { jobs: [CARD] },
        { jobs: [] },
        { jobs: [CARD] },
        { jobs: [] },
        { jobs: [CARD] },
      ],
    });
    await open('/trabajo');
    await press('Hostelería');
    await search('astronauta');
    await press('Quitar «astronauta» · 1 oferta');
    expect(await screen.findByText('1 resultado')).toBeTruthy();
    const queries = calls.filter((c) => c.path === JOBS).map((c) => c.query);
    expect(queries).toContain('?q=astronauta&category=hosteleria');
    expect(queries.at(-1)).toBe('?category=hosteleria');
  });

  test('abrir un resultado guarda la búsqueda, sin tener que pulsar Intro', async () => {
    mockServer({
      [RECOMMENDED]: [{ jobs: [] }],
      [JOBS]: [{ jobs: [CARD] }, { jobs: [CARD] }],
      [`${JOBS}/${JOB.id}`]: [JOB],
    });
    await open('/trabajo');
    await search('barra');
    await screen.findByText('1 resultado');
    await fireEvent.press(screen.getByText(CARD.title));
    expect(useRecentSearches.getState().terms).toEqual(['barra']);
  });

  test('se vuelve a leer lo que se envió', async () => {
    const application: Application = {
      id: id('005c1'),
      job: CARD,
      status: 'en-proceso',
      hired: false,
      createdAt: '2026-12-21T10:00:00.000Z',
      updatedAt: '2026-12-21T10:00:00.000Z',
    };
    mockServer({
      '/v1/trabajo/contracts': [{ contracts: [] }],
      '/v1/trabajo/applications': [{ applications: [application] }],
      [`/v1/trabajo/applications/${application.id}`]: [
        { coverLetter: 'Me gustaría entrar.', answers: [{ question: '¿Carné?', answer: 'Sí' }] },
      ],
    });
    await open('/trabajo/candidaturas');
    await press(/^Ver lo que envié a /);
    expect(await screen.findByText('Me gustaría entrar.')).toBeTruthy();
    expect(screen.getByText('¿Carné?')).toBeTruthy();
    await press('Guardar como carta');
    expect((await screen.findByLabelText('Texto')).props.value).toBe('Me gustaría entrar.');
  });

  test('el aviso de una oferta cerrada sin decidir se entiende', () => {
    const notice = {
      id: 'x',
      kind: 'trabajo.closed' as const,
      detail: null,
      ref: JOB.id,
      others: 0,
      actors: [],
      at: '2026-12-26T10:00:00.000Z',
      read: false,
    };
    const { title } = noticeText(notice as never, i18n.t, { euros: String, date: String });
    expect(title).toBe('Una oferta a la que te inscribiste ya no admite candidaturas');
  });
});

describe('Lo que la empresa mira a diario', () => {
  test('el panel dice en qué oferta hay gente nueva y cómo la ven', async () => {
    const own: MyCompany = {
      ...COMPANY,
      description: '',
      restaurantId: null,
      role: 'propietario',
      responseHours: 5,
    };
    const base = `/v1/trabajo/employer/companies/${COMPANY.id}`;
    mockServer({
      '/v1/trabajo/employer/companies': [{ companies: [own] }],
      [`${base}/jobs`]: [{ jobs: [{ ...CARD, applicants: 4, unopened: 3 }] }],
      [`${base}/activity`]: [{ activity: [] }],
      [`${base}/contracts`]: [{ contracts: [] }],
      [`${base}/stats`]: [
        { openJobs: 1, applications: 4, contractsSigned: 0, paidCents: 0, rating: null },
      ],
    });
    await open(`/trabajo/empresas/${COMPANY.id}`);
    await waitFor(() => expect(screen.getByText(/^3 nuevas · 4 personas inscritas/)).toBeTruthy());
    expect(screen.getByText('Así te ven los candidatos')).toBeTruthy();
    expect(screen.getByText('Responde en 5 horas')).toBeTruthy();
  });
});
