import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import * as Notifications from 'expo-notifications';
import { Animated, AppState, type AppStateStatus } from 'react-native';
import { chromeScrollTracker, chromeShown, showChrome } from '@/shell/chrome';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { useSession } from '@/state/session';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

const PREFS = '/v1/notification-preferences';
const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
/** El teléfono avisa a la app de que pasa a segundo plano o vuelve. */
const appGoes = (state: AppStateStatus) =>
  act(async () => {
    AppState.currentState = state;
    const { calls } = jest.mocked(AppState.addEventListener).mock;
    calls.forEach(([event, run]) => event === 'change' && (run as (s: string) => void)(state));
  });
/** Con el menú plegado, ¿qué se le pide a la animación? */
const foldMenus = () => {
  chromeScrollTracker()(100, 600, 4000);
  return jest.spyOn(Animated, 'timing');
};
const shownAgain = [chromeShown, expect.objectContaining({ toValue: 1 })] as const;

beforeEach(() => {
  compileWith();
  signedIn();
  jest.clearAllMocks();
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener');
  useNotificationPrefs.setState({ prefs: null });
});
afterEach(() => {
  jest.restoreAllMocks();
  showChrome();
});

test('al cambiar de pantalla o de sección los menús plegados vuelven', async () => {
  mockServer({});
  await renderRouter(routes(), { initialUrl: '/comida' });
  const timing = foldMenus();
  await fireEvent.press(screen.getByTestId('section-orders'));
  expect(timing).toHaveBeenCalledWith(...shownAgain);
  timing.mockRestore();
  // Lo que tardan en moverse no se escucha el desplazamiento.
  await act(async () => void (await new Promise((done) => setTimeout(done, 400))));
  const again = foldMenus();
  await fireEvent.press(screen.getByTestId('tab-tienda'));
  expect(again).toHaveBeenCalledWith(...shownAgain);
});

test('en un chat no hay barra de pilares; en la lista de chats, sí', async () => {
  mockServer({});
  await renderRouter(routes(), { initialUrl: '/mensajes' });
  expect(screen.getByTestId('tab-center')).toBeTruthy();
  await renderRouter(routes(), { initialUrl: '/mensajes/nuevo' });
  expect(screen.queryByTestId('tab-center')).toBeNull();
});

test.each(['/ajustes', '/banco'])('el botón central se marca en %s', async (initialUrl) => {
  mockServer({});
  await renderRouter(routes(), { initialUrl });
  const marked = () => !!screen.getByTestId('tab-center').props.accessibilityState.selected;
  expect(marked()).toBe(true);
  await fireEvent.press(screen.getByTestId('tab-comida'));
  expect(marked()).toBe(false);
});

test('con avisos sin ver, el botón central y su opción lo marcan y lo dicen', async () => {
  mockServer({ '/v1/notices': [{ notices: [], unread: 3 }] });
  await renderRouter(routes(), { initialUrl: '/comida' });
  const more = await screen.findByRole('button', { name: 'Más de LUMEN, con cosas sin ver' });
  expect(screen.getByTestId('tab-center-dot')).toBeTruthy();
  await fireEvent.press(more);
  expect(screen.getByRole('button', { name: 'Notificaciones, 3 sin ver' })).toBeTruthy();
});

test('una pantalla que falla deja la barra y se puede volver atrás', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockServer({});
  const Broken = () => {
    throw new Error('no se puede pintar');
  };
  await renderRouter({ ...routes(), '(pilares)/ajustes/index': Broken }, { initialUrl: '/inicio' });
  await fireEvent.press(screen.getByRole('button', { name: 'Ajustes' }));
  expect(screen.getByText('Algo ha ido mal')).toBeTruthy();
  expect(screen.getByTestId('tab-inicio')).toBeTruthy();
  await fireEvent.press(await screen.findByRole('button', { name: 'Atrás' }));
  expect(screen).toHavePathname('/inicio');
});

test('al volver tras un minuto fuera se pone al día; por un momento, no', async () => {
  const real = Date.now;
  let ahead = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => real() + ahead);
  const calls = mockServer({});
  const asked = () => calls.filter(({ path }) => path === '/v1/home').length;
  await renderRouter(routes(), { initialUrl: '/inicio' });
  await waitFor(() => expect(asked()).toBe(1));
  await appGoes('background');
  ahead += 5_000;
  await appGoes('active');
  expect(asked()).toBe(1);
  // iOS pasa por «inactive» antes de «background»: cuenta desde que se deja de usar.
  await appGoes('inactive');
  ahead += 40_000;
  await appGoes('background');
  ahead += 40_000;
  await appGoes('active');
  expect(asked()).toBe(2);
});

describe('recordatorios para volver', () => {
  const bodies = () => schedule.mock.calls.map(([{ content }]) => content.body);
  const verified = (yes: boolean) =>
    useSession.setState(({ account }) => ({ account: { ...account!, verified: yes } }));
  beforeEach(() => {
    verified(true);
    useNotificationPrefs.setState({ prefs: null, fresh: false });
  });

  test('al abrir la app, uno por apartado y sin nombrar Citas (SEC-05); al volver se retrasan', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await waitFor(() => expect(schedule).toHaveBeenCalledTimes(3));
    expect(bodies()).toEqual([
      expect.stringContaining('cuenta'),
      expect.stringContaining('ofertas'),
      expect.stringContaining('Social'),
    ]);
    await appGoes('active');
    await waitFor(() => expect(schedule).toHaveBeenCalledTimes(6));
  });

  test('sin verificar no se recuerdan Banco ni Trabajo, que aún no se pueden usar (S3-10)', async () => {
    mockServer({});
    verified(false);
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await waitFor(() => expect(schedule).toHaveBeenCalledTimes(1));
    expect(bodies()).toEqual([expect.stringContaining('Social')]);
  });

  test('las preferencias se traen al abrir: un pilar con los avisos apagados no se recuerda', async () => {
    const topics = { ...NOTIFICATION_DEFAULTS.topics, banco: false };
    const calls = mockServer({ [PREFS]: [{ ...NOTIFICATION_DEFAULTS, topics }] });
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await waitFor(() => expect(useNotificationPrefs.getState().prefs?.topics.banco).toBe(false));
    await waitFor(() => expect(schedule.mock.calls.length).toBeGreaterThanOrEqual(5));
    expect(bodies().slice(3)).toEqual([
      expect.stringContaining('ofertas'),
      expect.stringContaining('Social'),
    ]);
    // Ya las tiene: volver a la app no las pide otra vez.
    await appGoes('active');
    expect(calls.filter(({ path }) => path === PREFS)).toHaveLength(1);
  });
});

test.each([
  ['/social/guardados', '/v1/social/saved', 'Guardados'],
  ['/citas/mi-perfil', '/v1/citas/status', 'Así te ven'],
  ['/citas/preferencias', '/v1/citas/status', 'A quién quieres ver'],
  ['/comida/pedido/p1', '/v1/comida/orders/p1', 'Pedido'],
])(
  '%s: si no carga lo dice y deja reintentar, con su cabecera',
  async (initialUrl, path, title) => {
    const calls = mockServer({ [path]: [serverFailure(503, 'UNAVAILABLE')] });
    await renderRouter(routes(), { initialUrl });
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(screen.getByRole('header', { name: title })).toBeTruthy();
    const asked = calls.length;
    await fireEvent.press(retry);
    await waitFor(() => expect(calls.length).toBeGreaterThan(asked));
  },
);
