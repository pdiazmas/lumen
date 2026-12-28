/** Lo que se debe y lo que se cobra antes de borrar la cuenta (ronda 9, D-247). */
import { workToday } from '@/pillars/trabajo/today';
import { i18n } from '@/shell/i18n';
import { useSession } from '@/state/session';
import { compileWith } from '@/testing/pillars';
import { renderRouter, screen } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, signedIn } from '@/testing/router';
import { CONTRACT, button, id, press } from '@/testing/trabajoForms';

const SETTLEMENT = '/v1/trabajo/settlement';
const owed = CONTRACT;
const due = { ...CONTRACT, id: id('005f8'), side: 'trabajador' as const, companyName: 'Bar Nou' };
const open = (change: object = {}, initialUrl = '/privacidad/borrar') => {
  useSession.setState({ account: { ...TEST_ACCOUNT, verified: true, ...change } });
  return renderRouter(routes(), { initialUrl });
};

beforeEach(async () => {
  compileWith();
  await i18n.changeLanguage('es');
  await signedIn();
});

test('dice qué hay que pagar antes y qué dinero se perdería, y lleva a pagarlo', async () => {
  const both = { toPay: [owed], toWait: [], toCollect: [due] };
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

test('lo que se debe a quien no tiene cuenta se explica sin impedir el borrado', async () => {
  const waiting = { toPay: [], toWait: [owed], toCollect: [] };
  mockServer({ [SETTLEMENT]: [waiting, waiting] });
  await open();
  expect(await screen.findByText(/^Debes 1 turno que aún no se puede cobrar: 55/)).toBeTruthy();
  await press('Turnos sin pagar');
  expect(await screen.findByText('Esperan a que abran su cuenta')).toBeTruthy();
});

test('un turno de una empresa que cerró no sale por cobrar', async () => {
  mockServer({
    '/v1/trabajo/contracts': [
      { contracts: [{ ...due, startsOn: workToday(-3), companyGone: true }] },
    ],
    '/v1/trabajo/applications': [{ applications: [] }],
  });
  await open({}, '/trabajo/candidaturas');
  expect(await screen.findByText('Sin pagar por LUMEN')).toBeTruthy();
  expect(screen.getByText(/^La empresa ha cerrado en LUMEN/)).toBeTruthy();
  expect(screen.queryByText('Por cobrar')).toBeNull();
});

test('sin nada pendiente no dice nada', async () => {
  mockServer({ [SETTLEMENT]: [{ toPay: [], toWait: [], toCollect: [] }] });
  await open();
  expect(await screen.findByText('Se conserva, sin tus datos de contacto')).toBeTruthy();
  expect(screen.queryByText('Turnos sin pagar')).toBeNull();
});
