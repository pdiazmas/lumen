/** Con mala cobertura: repetir algo ya hecho no da error, y lo que no ha cargado se dice (ronda 6, D-244). */
import type { Application, MyCompany } from '@lumen/contracts';
import { useSession } from '@/state/session';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { APPLICANT, CARD, COMPANY, JOB, id, button, press } from '@/testing/trabajoForms';

const EMPLOYER = '/v1/trabajo/employer';
const MINE = `${EMPLOYER}/companies`;
const TEAM = `${MINE}/${COMPANY.id}/members`;
const APPLICANTS = `${EMPLOYER}/jobs/${JOB.id}/applicants`;
const OWN: MyCompany = { ...COMPANY, description: '', restaurantId: null, role: 'propietario' };
const TOTALS = { vista: 0, 'en-proceso': 1, finalista: 1, contratada: 0, descartada: 0 };
const APPLICATION: Application = {
  id: id('005c1'),
  job: CARD,
  status: 'finalista',
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  hired: false,
};
const open = (initialUrl: string) => renderRouter(routes(), { initialUrl });

beforeEach(() => {
  signedIn();
  useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
});

test('retirar una candidatura que ya no está es haberla retirado', async () => {
  mockServer({
    '/v1/trabajo/applications': [{ applications: [APPLICATION] }, { applications: [] }],
    '/v1/trabajo/contracts': [{ contracts: [] }],
    [`/v1/trabajo/applications/${APPLICATION.id}`]: [serverFailure(404, 'NOT_FOUND')],
  });
  await open('/trabajo/candidaturas');
  await press(/^Retirar la candidatura/);
  await press('Retirar');
  expect(await screen.findByText('Aún no te has inscrito')).toBeTruthy();
});

test('con un contrato enviado, la candidatura dice que falta firmarlo', async () => {
  mockServer({
    '/v1/trabajo/applications': [{ applications: [{ ...APPLICATION, toSign: true }] }],
    '/v1/trabajo/contracts': [{ contracts: [] }],
  });
  await open('/trabajo/candidaturas');
  expect(await screen.findByText('Contrato por firmar')).toBeTruthy();
});

test('si las invitaciones no cargan se dice, en vez de parecer que no hay', async () => {
  mockServer({
    [MINE]: [{ companies: [] }, { companies: [] }],
    [`${EMPLOYER}/invitations`]: [serverFailure(500, 'INTERNAL'), { companies: [] }],
  });
  await open('/trabajo/empresas');
  expect(await screen.findByText('No se han podido cargar tus invitaciones.')).toBeTruthy();
  await press('Reintentar');
  await waitFor(() =>
    expect(screen.queryByText('No se han podido cargar tus invitaciones.')).toBeNull(),
  );
});

test('un fallo cualquiera al invitar se explica', async () => {
  mockServer({
    [MINE]: [{ companies: [OWN] }],
    [TEAM]: [
      { members: [{ accountId: TEST_ACCOUNT.id, name: 'Laia', role: 'propietario' }] },
      serverFailure(429, 'RATE_LIMITED'),
    ],
  });
  await open(`/trabajo/empresas/${COMPANY.id}/equipo`);
  await fireEvent.changeText(await screen.findByLabelText('Usuario de LUMEN'), 'polvidal');
  await press('Invitar al equipo');
  expect(await screen.findByText(/^Demasiados intentos/)).toBeTruthy();
});

test('una carta a medias sigue escrita al cerrar y volver a abrir', async () => {
  mockServer({ '/v1/trabajo/letters': [{ letters: [] }] });
  await open('/trabajo/cartas');
  await press('Nueva carta');
  await fireEvent.changeText(await screen.findByLabelText(/^Nombre/), 'Para hostelería');
  await press('Cerrar');
  await press('Nueva carta');
  expect(await screen.findByDisplayValue('Para hostelería')).toBeTruthy();
});

test('al cambiar de filtro no se queda a la vista la lista de antes', async () => {
  mockServer({
    [APPLICANTS]: [
      { applicants: [APPLICANT], totals: TOTALS },
      serverFailure(500, 'INTERNAL'),
      { applicants: [], totals: TOTALS },
    ],
    [`/v1/trabajo/jobs/${JOB.id}`]: [JOB],
  });
  await open(`/trabajo/candidatos/${JOB.id}`);
  expect(await screen.findByText('Marta Soler')).toBeTruthy();
  await press('En proceso · 1');
  // Los filtros siguen: solo falta la lista, que se puede reintentar.
  await press('Reintentar');
  expect(await screen.findByText('Nadie en este estado')).toBeTruthy();
  expect(screen.queryByText('Marta Soler')).toBeNull();
  expect(await button('Finalistas · 1')).toBeTruthy();
});
