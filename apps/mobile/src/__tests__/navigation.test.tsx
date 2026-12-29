import { router } from 'expo-router';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { finishOnboarding, rememberStep } from '@/state/onboarding';
import { useSession } from '@/state/session';
import { usePendingLink } from '@/links/pendingLink';

const ID = '01900000-0000-7000-8000-0000000000aa';
const LIST = `/comida/lista/${ID}`;

beforeEach(() => {
  signedIn();
  usePendingLink.setState({ path: null });
  mockServer({});
});

describe('abrir un enlace', () => {
  test('sin sesión se recuerda y se abre al entrar, con Inicio debajo', async () => {
    useSession.setState({ status: 'signedOut', account: null, tokens: null });
    await renderRouter(routes(), { initialUrl: '/social/perfil/laiagiro' });
    expect(screen).toHavePathname('/');
    expect(screen.getByText('Entra o crea tu cuenta para ver lo que te han enviado.')).toBeTruthy();
    await act(async () => {
      signedIn();
      router.replace('/inicio');
    });
    await waitFor(() => expect(screen).toHavePathname('/social/perfil/laiagiro'));
    expect(usePendingLink.getState().path).toBeNull();
    await act(async () => router.back());
    expect(screen).toHavePathname('/inicio');
  });

  test('se recuerda con sus parámetros: el de una llamada dice en ellos con quién es', async () => {
    useSession.setState({ status: 'signedOut', account: null, tokens: null });
    await renderRouter(routes(), { initialUrl: `/llamada/${ID}?de=${ID}` });
    expect(usePendingLink.getState().path).toBe(`/llamada/${ID}?de=${ID}`);
  });

  test('con el alta a medias se termina antes, y el enlace espera (NUC-02)', async () => {
    await rememberStep('/modos');
    await renderRouter(routes(), { initialUrl: LIST });
    await waitFor(() => expect(screen).toHavePathname('/modos'));
    expect(usePendingLink.getState().path).toBe(LIST);
    await finishOnboarding();
  });

  test('una pantalla de pago no se recuerda', async () => {
    useSession.setState({ status: 'signedOut', account: null, tokens: null });
    await renderRouter(routes(), { initialUrl: '/banco/enviar' });
    expect(usePendingLink.getState().path).toBeNull();
  });

  test('cerrar sesión no deja la pantalla que se veía para quien entre después', async () => {
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await act(async () => useSession.getState().signOut());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(usePendingLink.getState().path).toBeNull();
  });
});

describe('Inicio queda siempre debajo (TRV-01)', () => {
  test('ir a un pilar desde Inicio y volver atrás lleva a Inicio, no fuera de la app', async () => {
    compileWith();
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await fireEvent.press(screen.getByTestId('tab-tienda'));
    expect(screen).toHavePathname('/tienda');
    // Otro pilar ocupa el sitio del anterior.
    await fireEvent.press(screen.getByTestId('tab-social'));
    expect(screen).toHavePathname('/social');
    await act(async () => router.back());
    expect(screen).toHavePathname('/inicio');
  });

  test('tocar el pilar abierto, en la barra o en la órbita, vuelve a su portada', async () => {
    compileWith();
    await renderRouter(routes(), { initialUrl: '/banco' });
    const onHome = () => screen.getByTestId('section-account').props.accessibilityState.selected;
    await fireEvent.press(screen.getByTestId('section-cards'));
    expect(onHome()).toBe(false);
    await fireEvent.press(screen.getByTestId('tab-center'));
    await fireEvent.press(screen.getByRole('button', { name: 'Banco' }));
    expect(onHome()).toBe(true);
  });

  test('desde un enlace, la flecha vuelve a Inicio', async () => {
    await renderRouter(routes(), { initialUrl: LIST });
    await fireEvent.press(screen.getAllByRole('button', { name: 'Atrás' })[0]!);
    expect(screen).toHavePathname('/inicio');
  });
});

describe('lo que llega por un enlace', () => {
  test.each([
    ['/social/perfil/laiagiro', '/v1/social/profiles/laiagiro', 'Este perfil no está disponible'],
    [LIST, `/v1/comida/lists/${ID}`, 'Esta lista no está disponible'],
  ])('%s: sin conexión deja reintentar; si no existe, lo dice', async (url, path, gone) => {
    mockServer({ [path]: [serverFailure(500, 'INTERNAL'), serverFailure(404, 'NOT_FOUND')] });
    await renderRouter(routes(), { initialUrl: url });
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(screen.queryByText(gone)).toBeNull();
    await fireEvent.press(retry);
    expect(await screen.findByText(gone)).toBeTruthy();
  });
});
