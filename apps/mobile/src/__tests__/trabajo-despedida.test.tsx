/** Lo que se debe y lo que se cobra antes de borrar la cuenta (ronda 9, D-247). */
import { i18n } from '@/shell/i18n';
import { useSession } from '@/state/session';
import { renderRouter, screen } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, signedIn } from '@/testing/router';
import { CONTRACT, button, id, press } from '@/testing/trabajoForms';

const SETTLEMENT = '/v1/trabajo/settlement';
const owed = CONTRACT;
const due = { ...CONTRACT, id: id('005f8'), side: 'trabajador' as const, companyName: 'Bar Nou' };
const open = (change: object = {}) => {
  useSession.setState({ account: { ...TEST_ACCOUNT, verified: true, ...change } });
  return renderRouter(routes(), { initialUrl: '/privacidad/borrar' });
};

beforeEach(async () => {
  await i18n.changeLanguage('es');
  await signedIn();
});

test('dice qué hay que pagar antes y qué dinero se perdería, y lleva a pagarlo', async () => {
  const both = { toPay: [owed], toCollect: [due] };
  mockServer({ [SETTLEMENT]: [both, both] });
  // También con la cuenta cerrada, que es quien no tenía otra forma de llegar.
  await open({ status: 'closed' });
  expect(await screen.findByText(/^Debes 1 turno: 55/)).toBeTruthy();
  expect(screen.getByText(/^Te deben 1 turno: 55/)).toBeTruthy();
  await press('Turnos sin pagar');
  expect(await button(/^Pagar 55.* a Marta Soler/)).toBeTruthy();
  expect(screen).toHavePathname('/trabajo/pendientes');
  expect(screen.queryByRole('button', { name: /^Valora/ })).toBeNull();
});

test('sin nada pendiente no dice nada', async () => {
  mockServer({ [SETTLEMENT]: [{ toPay: [], toCollect: [] }] });
  await open();
  expect(await screen.findByText('Se conserva, sin tus datos de contacto')).toBeTruthy();
  expect(screen.queryByText('Turnos sin pagar')).toBeNull();
});
