/** Listas largas, lo que se avisa al publicar y lo que se deja de ver (ronda 4, D-242). */
import type { Notice, WorkContract } from '@lumen/contracts';
import { noticeTarget, noticeText } from '@/center/text';
import { dayFromToday } from '@/shell/calendarDay';
import { i18n } from '@/shell/i18n';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import {
  APPLICANT,
  CARD,
  COMPANY,
  CONTRACT,
  JOB,
  PROFILE,
  fillShift,
} from '@/testing/trabajoForms';

const other = (n: number) => `01900000-0000-7000-8000-00000000900${n}`;
const NEXT = `1_${other(9)}`;
const EMPLOYER = '/v1/trabajo/employer';
const APPLICANTS = `${EMPLOYER}/jobs/${JOB.id}/applicants`;
const PANEL = `${EMPLOYER}/companies/${COMPANY.id}`;
const mine = {
  companies: [{ ...COMPANY, description: '', restaurantId: null, role: 'propietario' as const }],
};
const open = (initialUrl: string) => renderRouter(routes(), { initialUrl });
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));

beforeEach(() => signedIn());

describe('Listas por páginas', () => {
  const second = {
    ...APPLICANT,
    id: other(1),
    status: 'vista' as const,
    profile: { ...PROFILE, name: 'Pol Riera' },
  };

  test('las candidaturas de una oferta siguen en otra página, sin repetir a nadie', async () => {
    const calls = mockServer({
      [APPLICANTS]: [
        { applicants: [APPLICANT], next: NEXT },
        { applicants: [APPLICANT], next: NEXT },
        // Entre medias se ha movido: la misma persona llega otra vez en la página siguiente.
        { applicants: [APPLICANT, second] },
      ],
      [`/v1/trabajo/jobs/${JOB.id}`]: [JOB],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    await press('Ver más');
    expect(await screen.findByText('Pol Riera')).toBeTruthy();
    expect(screen.getAllByText('Marta Soler')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
    expect(calls.at(-1)).toMatchObject({ path: APPLICANTS, query: `?after=${NEXT}` });
  });

  test('si la página siguiente falla se dice, y lo leído sigue a la vista', async () => {
    mockServer({
      [APPLICANTS]: [{ applicants: [APPLICANT], next: NEXT }, serverFailure(500, 'INTERNAL')],
      [`/v1/trabajo/jobs/${JOB.id}`]: [JOB],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    await press('Ver más');
    expect(await screen.findByText(/^No se ha podido cargar más/)).toBeTruthy();
    expect(screen.getByText('Marta Soler')).toBeTruthy();
  });

  test('las ofertas de una alerta siguen por su búsqueda', async () => {
    const alert = { id: other(2), query: { q: 'barra' }, fresh: 100, createdAt: JOB.publishedAt };
    const calls = mockServer({
      '/v1/trabajo/alerts': [{ alerts: [alert] }, { alerts: [alert] }],
      [`/v1/trabajo/alerts/${alert.id}/opening`]: [
        { jobs: [CARD], next: other(9) },
        { jobs: [CARD], next: other(9) },
      ],
      '/v1/trabajo/jobs': [{ jobs: [{ ...CARD, id: other(3), title: 'Barista' }] }],
    });
    await open('/trabajo/alertas');
    expect(await screen.findByText('Más de 99 ofertas nuevas')).toBeTruthy();
    await press(/^barra/);
    await press('Ver más');
    expect(await screen.findByText('Barista')).toBeTruthy();
    const { query } = calls.find((call) => call.path === '/v1/trabajo/jobs')!;
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      q: 'barra',
      after: other(9),
      order: 'recientes',
    });
  });

  test('en el panel no se cuentan las cerradas ni los contratos que faltan por leer', async () => {
    mockServer({
      [`${EMPLOYER}/companies`]: [mine],
      [`${PANEL}/jobs`]: [{ jobs: [CARD, { ...CARD, id: other(4), open: false }], next: NEXT }],
      [`${PANEL}/contracts`]: [
        { contracts: [{ ...CONTRACT, paidAt: CONTRACT.workerSignedAt, myRating: 5 }], next: NEXT },
      ],
      [`${PANEL}/activity`]: [{ activity: [] }],
    });
    await open(`/trabajo/empresas/${COMPANY.id}`);
    expect(await screen.findByText('Ofertas abiertas (1)')).toBeTruthy();
    expect(screen.getByText('Ofertas cerradas')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Ver contratos anteriores' })).toBeTruthy();
  });
});

describe('Publicar sin discriminar y con la jornada clara', () => {
  const PUBLISH = `/trabajo/empresas/${COMPANY.id}/publicar`;

  test('avisa de lo que puede excluir y de las horas, y deja publicar', async () => {
    mockServer({ [`${EMPLOYER}/companies`]: [mine] });
    await open(PUBLISH);
    await fillShift(dayFromToday(5), '14');
    expect(screen.queryByText('Puede dejar fuera a alguien')).toBeNull();
    // De 20:00 a 01:00: cinco horas, algunas de noche.
    expect(screen.getByText(/Hay horas de noche/)).toBeTruthy();
    expect(screen.queryByText(/descanso de 15 minutos/)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Hora de inicio'), '0800');
    await fireEvent.changeText(screen.getByLabelText('Horas'), '10');
    expect(screen.queryByText(/Hay horas de noche/)).toBeNull();
    expect(screen.getByText(/Son más de 9 horas/)).toBeTruthy();
    expect(screen.getByText(/descanso de 15 minutos/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Descripción'), 'Chica joven para barra.');
    expect(await screen.findByText('Puede dejar fuera a alguien')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publicar oferta' })).toBeEnabled();
  });

  test('una pregunta que no se puede hacer se explica', async () => {
    mockServer({
      [`${EMPLOYER}/companies`]: [mine],
      [`${PANEL}/jobs`]: [serverFailure(422, 'QUESTION_NOT_ALLOWED')],
    });
    await open(PUBLISH);
    await fillShift(dayFromToday(5), '14');
    await fireEvent.changeText(
      screen.getByLabelText('Preguntas para quien se inscribe'),
      '¿Tienes hijos?',
    );
    await press('Publicar oferta');
    expect(await screen.findByText(/no se puede preguntar en una selección/)).toBeTruthy();
  });
});

describe('Contratos', () => {
  const offer = (contract: Partial<WorkContract>) =>
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        {
          contracts: [
            {
              ...CONTRACT,
              side: 'trabajador',
              startsOn: dayFromToday(3),
              workerSignedAt: null,
              ...contract,
            },
          ],
        },
      ],
      [`/v1/trabajo/contracts/${CONTRACT.id}/signature`]: [serverFailure(409, 'SHIFT_OVERLAP')],
    });

  test('dice qué contrato es, hasta cuándo y qué no sustituye', async () => {
    offer({ jobContract: 'temporal', endsOn: '2027-06-30' });
    await open('/trabajo/candidaturas');
    await press(/^Revisar y firmar/);
    expect(await screen.findByText('Temporal')).toBeTruthy();
    expect(screen.getByText(/30 .*2027/)).toBeTruthy();
    expect(screen.getByText(/no sustituye al contrato de trabajo/)).toBeTruthy();
    await press('Firmar contrato');
    expect(await screen.findByText(/Ya has firmado otro turno a esa hora/)).toBeTruthy();
  });

  test('en un puesto temporal se pide el día en que termina', async () => {
    const calls = mockServer({
      [APPLICANTS]: [{ applicants: [APPLICANT] }, { applicants: [APPLICANT] }],
      [`/v1/trabajo/jobs/${JOB.id}`]: [{ ...JOB, contract: 'temporal' }],
      [`${EMPLOYER}/applications/${APPLICANT.id}/contract`]: [CONTRACT],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    await press('Enviar contrato a Marta Soler');
    const typed = (day: string) => day.split('-').reverse().join('');
    const write = (label: string, day: string) =>
      fireEvent.changeText(screen.getByLabelText(label), typed(day));
    const send = () => screen.getByRole('button', { name: 'Enviar contrato' });
    await write('Empieza', dayFromToday(5));
    expect(send()).toBeDisabled();
    await write('Termina', dayFromToday(4));
    expect(await screen.findByText('Tiene que ser el día en que empieza o después')).toBeTruthy();
    await write('Termina', dayFromToday(90));
    await fireEvent.press(send());
    await waitFor(() =>
      expect(calls.find((call) => call.path.endsWith('/contract'))?.body).toMatchObject({
        startsOn: dayFromToday(5),
        endsOn: dayFromToday(90),
      }),
    );
  });
});

describe('Lo que se ve y lo que se deja de ver', () => {
  test('de una persona descartada solo quedan el nombre y el titular', async () => {
    mockServer({
      [APPLICANTS]: [{ applicants: [{ ...APPLICANT, status: 'descartada' }] }],
      [`/v1/trabajo/jobs/${JOB.id}`]: [JOB],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    expect(await screen.findByText('Marta Soler')).toBeTruthy();
    expect(screen.queryByText(/Incorporación inmediata/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Ver el perfil/ })).toBeNull();
  });

  test('una oferta retirada por LUMEN no dice que esté en revisión', async () => {
    mockServer({
      [APPLICANTS]: [{ applicants: [] }],
      [`/v1/trabajo/jobs/${JOB.id}`]: [{ ...JOB, open: false, removed: true }],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    expect(await screen.findByText('Retirada por LUMEN')).toBeTruthy();
    expect(screen.queryByText('En revisión')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Volver a abrir' })).toBeNull();
  });

  test('en revisión se dice por qué la denuncian', async () => {
    mockServer({
      [APPLICANTS]: [{ applicants: [] }],
      [`/v1/trabajo/jobs/${JOB.id}`]: [
        { ...JOB, open: false, underReview: true, reportedFor: ['discriminatoria'] },
      ],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    expect(await screen.findByText(/Motivo: Es discriminatoria\./)).toBeTruthy();
  });

  test('una empresa se puede denunciar desde su ficha, y responde en días', async () => {
    const calls = mockServer({
      [`/v1/trabajo/companies/${COMPANY.id}`]: [
        { ...COMPANY, responseHours: 72, description: '', rating: null, jobs: [] },
      ],
      [`${EMPLOYER}/companies`]: [{ companies: [] }],
    });
    await open(`/trabajo/empresa/${COMPANY.id}`);
    expect(await screen.findByText('Responde en 3 días')).toBeTruthy();
    await press('Denunciar empresa');
    await fireEvent.press(await screen.findByLabelText('La oferta o la empresa no existen'));
    await press('Enviar denuncia');
    expect(await screen.findByText('Denuncia enviada')).toBeTruthy();
    expect(calls.find((call) => call.path.endsWith('/reports'))).toEqual({
      path: `/v1/trabajo/companies/${COMPANY.id}/reports`,
      body: { reason: 'falsa' },
    });
  });

  test('el perfil enseña cómo valoran las empresas', async () => {
    mockServer({
      '/v1/trabajo/profile': [{ profile: PROFILE, workRating: { average: 4.5, count: 3 } }],
    });
    await open('/trabajo/perfil');
    expect(await screen.findByText('Así te valoran las empresas')).toBeTruthy();
    expect(screen.getByText('4.5 de 5 · 3 valoraciones')).toBeTruthy();
  });

  test('el aviso de una oferta oculta lleva a su ficha de gestión', () => {
    const notice: Notice = {
      id: other(5),
      kind: 'trabajo.hidden',
      at: JOB.publishedAt,
      read: false,
      actors: [],
      others: 0,
      ref: JOB.id,
      topic: JOB.title,
    } as unknown as Notice;
    expect(noticeTarget(notice)).toEqual({
      pathname: '/trabajo/candidatos/[id]',
      params: { id: JOB.id },
    });
    expect(noticeText(notice, i18n.t, { euros: String, date: String }).title).toBe(
      'Una de tus ofertas ya no se ve',
    );
  });
});
