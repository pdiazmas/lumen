import type { Job } from '@lumen/contracts';
import { stateOf } from '@/pillars/trabajo/contractState';
import { useWorkDayLabel } from '@/pillars/trabajo/texts';
import { workToday } from '@/pillars/trabajo/today';
import { i18n } from '@/shell/i18n';
import { useTimeAgo } from '@/shell/useFormatDate';
import { useSession } from '@/state/session';
import { renderHook, renderRouter, screen } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { CARD, COMPANY, CONTRACT, JOB, button, id, press } from '@/testing/trabajoForms';

const EMPLOYER = '/v1/trabajo/employer';
const TOTALS = { vista: 0, 'en-proceso': 0, finalista: 0, contratada: 0, descartada: 0 };

const open = async (initialUrl: string) => {
  await renderRouter(routes(), { initialUrl });
};

beforeEach(async () => {
  await i18n.changeLanguage('es');
  await signedIn();
  useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
});

describe('El paso del tiempo en Trabajo', () => {
  test('un día de otro año lleva su año, y lo de hace años se cuenta en años', async () => {
    const { result } = await renderHook(() => ({ day: useWorkDayLabel(), ago: useTimeAgo() }));
    expect(result.current.day(workToday())).toBe('Hoy');
    expect(result.current.day('2024-03-05')).toMatch(/2024/);
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    expect(result.current.ago(daysAgo(3 * 365 + 5))).toMatch(/3 años/);
    expect(result.current.ago(daysAgo(65))).toMatch(/2 meses/);
  });

  test('un contrato temporal que ya acabó no sigue como firmado', () => {
    const contract = { ...CONTRACT, period: 'anual' as const, hours: null, totalCents: null };
    expect(stateOf({ ...contract, startsOn: '2026-01-10', endsOn: '2026-03-10' })).toBe('ended');
    expect(stateOf({ ...contract, startsOn: '2026-01-10', endsOn: workToday(3) })).toBe('signed');
  });

  const manage = async (extra: Partial<Job>) => {
    mockServer({
      [`/v1/trabajo/jobs/${JOB.id}`]: [{ ...JOB, open: false, ...extra }],
      [`${EMPLOYER}/jobs/${JOB.id}/applicants`]: [{ applicants: [], totals: TOTALS }],
    });
    await open(`/trabajo/candidatos/${JOB.id}`);
  };

  test('una oferta caducada dice por qué no se ve y se puede reabrir', async () => {
    await manage({ stale: true });
    expect(await screen.findByText(/Lleva más de 90 días publicada/)).toBeTruthy();
    expect(await button('Reabrir oferta')).toBeTruthy();
  });

  test('una por debajo del salario mínimo se corrige, no se reabre', async () => {
    await manage({ belowMinimum: true });
    expect(await screen.findByText(/Edítala y sube el sueldo/)).toBeTruthy();
    expect(await button('Editar oferta')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reabrir oferta' })).toBeNull();
  });

  test('aceptar una invitación sin perfil lleva a crearlo', async () => {
    const invited = { ...COMPANY, description: '', role: 'gestor', restaurantId: null };
    mockServer({
      [`${EMPLOYER}/companies`]: [{ companies: [] }],
      [`${EMPLOYER}/invitations`]: [{ companies: [invited] }],
      [`${EMPLOYER}/invitations/${COMPANY.id}`]: [serverFailure(409, 'PROFILE_REQUIRED')],
    });
    await open('/trabajo/empresas');
    await press(`Aceptar la invitación de ${COMPANY.name}`);
    expect(await button('Crear perfil')).toBeTruthy();
  });

  test('en mis candidaturas, un turno pasado no parece cerrado a mano', async () => {
    mockServer({
      '/v1/trabajo/contracts': [{ contracts: [] }],
      '/v1/trabajo/applications': [
        {
          applications: [
            {
              id: id('005c1'),
              job: { ...CARD, open: false, contract: 'turno', shiftDate: workToday(-4) },
              status: 'enviada',
              createdAt: '2026-12-21T10:00:00.000Z',
              updatedAt: '2026-12-21T10:00:00.000Z',
              hired: false,
            },
          ],
        },
      ],
    });
    await open('/trabajo/candidaturas');
    expect(await screen.findByText('Ya pasó')).toBeTruthy();
  });
});
