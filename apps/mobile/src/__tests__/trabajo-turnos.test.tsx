/** Lo que quien vive de turnos, y quien los publica cada semana, mira a diario (ronda 5, D-243). */
import type { Job, MyCompany, Notice, WorkContract } from '@lumen/contracts';
import { noticeTarget, noticeText } from '@/center/text';
import { stateOf, wayOut } from '@/pillars/trabajo/contractState';
import { useRecentSearches } from '@/pillars/trabajo/recentSearches';
import { workToday } from '@/pillars/trabajo/today';
import { i18n } from '@/shell/i18n';
import { useSession } from '@/state/session';
import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import {
  APPLICANT,
  CARD,
  COMPANY,
  CONTRACT,
  JOB,
  PROFILE,
  id,
  press,
} from '@/testing/trabajoForms';

const EMPLOYER = '/v1/trabajo/employer';
const MINE = `${EMPLOYER}/companies`;
const JOB_PATH = `/v1/trabajo/jobs/${JOB.id}`;
const APPLICANTS = `${EMPLOYER}/jobs/${JOB.id}/applicants`;
const OWN: MyCompany = { ...COMPANY, description: '', restaurantId: null, role: 'propietario' };
const TOTALS = { vista: 1, 'en-proceso': 0, finalista: 1, contratada: 0, descartada: 0 };

/** Un turno firmado, visto por quien lo trabaja. */
const shift = (change: Partial<WorkContract> = {}): WorkContract => ({
  ...CONTRACT,
  side: 'trabajador',
  shiftPlan: { startsAt: '20:00', hours: 5, place: '' },
  ...change,
});
const open = (initialUrl: string) => renderRouter(routes(), { initialUrl });

beforeEach(() => {
  compileWith();
  signedIn();
  useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
});

describe('Turnos por venir y por cobrar', () => {
  test('de un vistazo, el próximo turno y cuánto se debe', async () => {
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [
        {
          contracts: [
            shift({ id: id('005f1'), startsOn: workToday(-3) }),
            shift({ id: id('005f2'), startsOn: workToday(-2), totalCents: 4500 }),
            shift({ id: id('005f3'), startsOn: workToday(1) }),
            shift({ id: id('005f4'), startsOn: workToday(4) }),
          ],
        },
      ],
    });
    await open('/trabajo/candidaturas');
    expect(await screen.findByText('Próximo turno')).toBeTruthy();
    expect(screen.getByText(/^Mañana · /)).toBeTruthy();
    expect(screen.getByText(/^100,00\s€ · 2 turnos$/)).toBeTruthy();
  });

  test('el estado depende del día y de si queda a quién pagar', () => {
    expect(stateOf(shift({ startsOn: workToday(-2) }))).toBe('awaiting');
    // De noche se acaba al día siguiente: hasta entonces no se debe nada.
    expect(stateOf(shift({ startsOn: workToday(-1) }))).toBe('signed');
    // El mismo día todavía se está trabajando.
    expect(stateOf(shift({ startsOn: workToday() }))).toBe('signed');
    expect(stateOf(shift({ startsOn: workToday(-2), side: 'empresa' }))).toBe('owed');
    const gone = shift({ startsOn: workToday(-2), side: 'empresa', workerGone: true });
    expect(stateOf(gone)).toBe('signed');
    expect(wayOut(gone)).toBeNull();
  });

  test('si ahora no se puede firmar, dice que sigue pendiente', async () => {
    const pending = shift({ startsOn: workToday(3), workerSignedAt: null });
    mockServer({
      '/v1/trabajo/applications': [{ applications: [] }],
      '/v1/trabajo/contracts': [{ contracts: [pending] }],
      [`/v1/trabajo/contracts/${pending.id}/signature`]: [serverFailure(409, 'JOB_CLOSED')],
    });
    await open('/trabajo/candidaturas');
    await press(/^Revisar y firmar/);
    await press('Firmar contrato');
    expect(await screen.findByText(/Sigue pendiente: prueba más tarde/)).toBeTruthy();
  });

  test('en Inicio va primero el contrato por firmar, y luego el turno de mañana', async () => {
    const home = async (contracts: WorkContract[]) => {
      mockServer({
        '/v1/trabajo/applications': [{ applications: [] }],
        '/v1/trabajo/contracts': [{ contracts }],
        '/v1/trabajo/jobs/recommended': [{ jobs: [CARD] }],
      });
      return open('/inicio');
    };
    const tomorrow = shift({ id: id('005f2'), startsOn: workToday(1) });
    const first = await home([
      tomorrow,
      shift({ jobTitle: 'Sala', startsOn: workToday(5), workerSignedAt: null }),
    ]);
    expect(await screen.findByText('Sala')).toBeTruthy();
    expect(screen.getByText('Can Segre · Pendiente de firma')).toBeTruthy();
    await first.unmount();
    await home([tomorrow]);
    expect(await screen.findByText(/^Can Segre · Mañana · /)).toBeTruthy();
  });

  test('una oferta que choca con un turno firmado lo avisa', async () => {
    mockServer({
      [JOB_PATH]: [{ ...JOB, clash: true }],
      '/v1/trabajo/profile': [{ profile: PROFILE }],
    });
    await open(`/trabajo/oferta/${JOB.id}`);
    expect(await screen.findByText('Ya tienes un turno a esa hora')).toBeTruthy();
  });

  test('el aviso de turnos por pagar dice cuántos y lleva a la empresa', () => {
    const notice = {
      id: id('00901'),
      kind: 'trabajo.owed',
      at: JOB.publishedAt,
      read: false,
      actors: [],
      others: 2,
      ref: COMPANY.id,
    } as unknown as Notice;
    expect(noticeText(notice, i18n.t, { euros: String, date: String }).title).toBe(
      '3 turnos por pagar',
    );
    expect(noticeTarget(notice)).toEqual({
      pathname: '/trabajo/empresas/[id]',
      params: { id: COMPANY.id },
    });
  });
});

describe('Repetir una oferta', () => {
  const past: Job = {
    ...JOB,
    open: false,
    schedule: 'horas',
    contract: 'turno',
    shiftDate: workToday(-2),
    shiftPlan: { startsAt: '20:00', hours: 5, place: '' },
    salary: { minCents: 1100, maxCents: 1100, period: 'hora', agreement: 'Hostelería' },
  };

  test('la nueva sale rellena salvo el día, y se publica aparte', async () => {
    const calls = mockServer({
      [MINE]: [{ companies: [OWN] }],
      [JOB_PATH]: [past],
      [`${MINE}/${COMPANY.id}/jobs`]: [JOB],
    });
    await open(`/trabajo/empresas/${COMPANY.id}/publicar?copiar=${JOB.id}`);
    expect(await screen.findByDisplayValue('Refuerzo de barra')).toBeTruthy();
    expect(screen.getByLabelText('Día del turno').props.value).toBe('');
    expect(screen.getByDisplayValue('20:00')).toBeTruthy();
    const day = workToday(5);
    await fireEvent.changeText(
      screen.getByLabelText('Día del turno'),
      day.split('-').reverse().join(''),
    );
    await press('Publicar oferta');
    await waitFor(() =>
      expect(calls.find((call) => call.path === `${MINE}/${COMPANY.id}/jobs`)?.body).toMatchObject({
        title: 'Refuerzo de barra',
        shiftDate: day,
        shiftPlan: { startsAt: '20:00', hours: 5 },
      }),
    );
  });
});

describe('Candidatas de una oferta', () => {
  test('se filtran por estado, y se ve quién ya trabajó aquí', async () => {
    const known = { ...APPLICANT, workedBefore: 2 };
    const calls = mockServer({
      [APPLICANTS]: [
        { applicants: [known], totals: TOTALS },
        { applicants: [known], totals: TOTALS },
        { applicants: [], totals: { ...TOTALS, vista: 0 } },
        { applicants: [known], totals: TOTALS },
      ],
      [JOB_PATH]: [JOB],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
    expect(await screen.findByText('Ya trabajó aquí · 2 veces')).toBeTruthy();
    // Solo salen los estados en los que hay alguien.
    expect(screen.queryByRole('button', { name: /^Descartadas/ })).toBeNull();
    await press('Finalistas · 1');
    await waitFor(() => expect(calls.at(-1)?.query).toBe('?status=finalista'));
    await press('Por decidir · 1');
    expect(await screen.findByText('Nadie en este estado')).toBeTruthy();
    expect(calls.at(-1)?.query).toBe('?status=vista');
    await press('Ver todas');
    expect(await screen.findByText('Ya trabajó aquí · 2 veces')).toBeTruthy();
  });
});

describe('Primer perfil', () => {
  test('quien venía de inscribirse vuelve a la oferta al guardarlo', async () => {
    mockServer({
      '/v1/trabajo/profile': [
        { profile: null },
        PROFILE,
        { profile: PROFILE },
        { profile: PROFILE },
      ],
      [JOB_PATH]: [JOB, JOB],
    });
    await open(`/trabajo/perfil?oferta=${JOB.id}`);
    await fireEvent.changeText(await screen.findByLabelText('Titular'), PROFILE.headline);
    await fireEvent.changeText(screen.getByLabelText(/^Nombre/), PROFILE.name);
    // La provincia se elige: no se da por supuesta.
    expect(await screen.findByText('Te falta: Dónde')).toBeTruthy();
    await press('Lleida');
    await press('Guardar');
    expect(await screen.findByText('Barra y terraza.')).toBeTruthy();
  });

  test('las búsquedas recientes se olvidan al cerrar sesión', () => {
    useRecentSearches.getState().remember('barra');
    expect(useRecentSearches.getState().terms).toEqual(['barra']);
    useSession.setState({ status: 'signedOut' });
    expect(useRecentSearches.getState().terms).toEqual([]);
  });
});
