import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';
import { useSession } from '@/state/session';
import { usePendingLink } from '@/links/pendingLink';

const LIST = '/comida/lista/01900000-0000-7000-8000-0000000000aa';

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
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await fireEvent.press(screen.getByTestId('tab-comida'));
    expect(screen).toHavePathname('/comida');
    // Otro pilar ocupa el sitio del anterior.
    await fireEvent.press(screen.getByTestId('tab-tienda'));
    expect(screen).toHavePathname('/tienda');
    await act(async () => router.back());
    expect(screen).toHavePathname('/inicio');
  });

  test('desde un enlace, la flecha vuelve a Inicio', async () => {
    await renderRouter(routes(), { initialUrl: LIST });
    await fireEvent.press(screen.getAllByRole('button', { name: 'Atrás' })[0]!);
    expect(screen).toHavePathname('/inicio');
  });
});
