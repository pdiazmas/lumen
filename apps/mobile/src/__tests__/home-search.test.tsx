import type { HomeItem, PublicProfile } from '@lumen/contracts';
import { router } from 'expo-router';
import { Dimensions, ScrollView } from 'react-native';
import { noticesUnread } from '@/center/fresh';
import { refreshVisible } from '@/api/visible';
import { useUnreadChats } from '@/messaging/state';
import { useSession } from '@/state/session';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';

jest.mock('@/messaging/state', () => ({
  ...jest.requireActual('@/messaging/state'),
  useUnreadChats: jest.fn(() => 0),
}));
let mockBroken = false;
jest.mock('@/pillars/comida/HomeSummary', () => ({
  __esModule: true,
  default: () => {
    if (mockBroken) throw new Error('no se puede pintar');
    return null;
  },
}));

const LAIA: PublicProfile = {
  accountId: '01900000-0000-7000-8000-000000000008',
  username: 'laiagiro',
  displayName: 'Laia Giró',
  verified: true,
};
const item = (kind: HomeItem['kind'], count: number): HomeItem => ({
  topic: kind.split('.')[0] as HomeItem['topic'],
  kind,
  actors: [LAIA],
  count,
  at: '2026-12-23T10:00:00.000Z',
});
const open = (initialUrl = '/inicio') => renderRouter(routes(), { initialUrl });
type Node = { props: Record<string, unknown>; parent: Node | null };

beforeEach(() => {
  signedIn();
  noticesUnread(0);
  mockBroken = false;
  jest.mocked(useUnreadChats).mockReturnValue(0);
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_LUMEN_PILLARS;
});

describe('Inicio', () => {
  test('una sola tarjeta por pilar, la más reciente', async () => {
    const items = [item('citas.matches', 2), item('citas.likes', 3)];
    mockServer({ '/v1/home': [{ items, unread: 0 }] });
    await open();
    expect(await screen.findByText('2 matches nuevos')).toBeTruthy();
    expect(screen.queryByText('3 personas te han dado like')).toBeNull();
  });

  test('si la tarjeta de un pilar falla, el resto de Inicio sigue', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockBroken = true;
    mockServer({ '/v1/home': [{ items: [item('citas.matches', 2)], unread: 0 }] });
    await open();
    expect(await screen.findByText('2 matches nuevos')).toBeTruthy();
    expect(screen.queryByText('Algo ha ido mal')).toBeNull();
    jest.restoreAllMocks();
  });

  test.each([
    ['none', true],
    ['rejected', true],
    ['pending', false],
    ['approved', false],
  ])('con la verificación «%s», invitar a hacerla: %s', async (verification, invited) => {
    useSession.setState({ account: { ...TEST_ACCOUNT, verification } as never });
    mockServer({});
    await open();
    expect(screen.queryByText('Verifica tu identidad') !== null).toBe(invited);
  });

  test('si no se puede poner al día se dice, y lo que había sigue a la vista (R6-03)', async () => {
    const home = { items: [item('citas.matches', 2)], unread: 0 };
    mockServer({ '/v1/home': [home, serverFailure(503, 'INTERNAL')] });
    await open();
    await screen.findByText('2 matches nuevos');
    expect(screen.queryByText(/No se ha podido actualizar/)).toBeNull();
    const [scroll] = screen.root!.queryAll((n: Node) => !!n.props.refreshControl, {} as never);
    const { props } = scroll!.props.refreshControl as { props: { onRefresh: () => void } };
    await act(async () => props.onRefresh());
    expect(await screen.findByText(/No se ha podido actualizar/)).toBeTruthy();
    expect(screen.getByText('2 matches nuevos')).toBeTruthy();
  });

  test('un pilar que no contesta no apaga la campana (R6-04)', async () => {
    noticesUnread(2);
    mockServer({ '/v1/home': [{ items: [], unread: 1, failed: ['banco'] }] });
    await open();
    expect(await screen.findByRole('button', { name: 'Notificaciones, 2 sin ver' })).toBeTruthy();
  });

  test('los chats sin leer se ven y se oyen en la cabecera', async () => {
    jest.mocked(useUnreadChats).mockReturnValue(2);
    mockServer({});
    await open();
    expect(
      screen.getByRole('button', { name: 'Mensajes, 2 conversaciones sin leer' }),
    ).toBeTruthy();
    expect(screen.getAllByTestId('icon-button-dot')).toHaveLength(1);
  });

  test('se pide una vez al abrir y, al tirar para recargar, se piden todas sus tarjetas', async () => {
    const calls = mockServer({});
    const asked = (path: string) => calls.filter((call) => call.path === path).length;
    const all = () => ['/v1/home', '/v1/banco/account', '/v1/tienda/orders'].map(asked);
    await open();
    await waitFor(() => expect(all()).toEqual([1, 1, 1]));
    const [scroll] = screen.root!.queryAll((n: Node) => !!n.props.refreshControl, {} as never);
    const { props } = scroll!.props.refreshControl as { props: { onRefresh: () => void } };
    await act(async () => props.onRefresh());
    await waitFor(() => expect(all()).toEqual([2, 2, 2]));
  });
});

describe('secciones de un pilar', () => {
  test('tocar una pestaña lleva la página a su sitio', async () => {
    mockServer({});
    await open('/comida');
    const scrollTo = jest.spyOn(ScrollView.prototype as never, 'scrollTo' as never).mockClear();
    await fireEvent.press(screen.getByTestId('section-cart'));
    const x = 2 * Dimensions.get('window').width;
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ x }));
  });

  test('volver de una sección aparte (crear) deja marcada la que se tenía', async () => {
    mockServer({});
    await open('/social');
    await fireEvent.press(screen.getByTestId('section-explore'));
    await fireEvent.press(screen.getByTestId('section-create'));
    expect(screen).toHavePathname('/social/crear');
    await act(async () => router.back());
    expect(screen.getByRole('tab', { name: 'Explorar' }).props.accessibilityState.selected).toBe(
      true,
    );
  });

  test('recargar lo que se ve no pide las secciones que no se ven', async () => {
    const calls = mockServer({});
    // Restaurantes los pide para enseñar el pedido en curso.
    const asked = () => calls.filter(({ path }) => path === '/v1/comida/orders').length;
    await open('/comida');
    await waitFor(() => expect(asked()).toBe(1));
    await fireEvent.press(screen.getByTestId('section-addresses'));
    await act(async () => void (await refreshVisible()));
    expect(asked()).toBe(1);
  });
});

test('sin Social en la app, la persona encontrada abre un chat', async () => {
  process.env.EXPO_PUBLIC_LUMEN_PILLARS = 'comida';
  mockServer({ '/v1/directory': [{ profiles: [LAIA] }] });
  await open('/buscar');
  await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), 'laia');
  await fireEvent.press(await screen.findByText('Laia Giró'));
  expect(screen).toHavePathname(`/mensajes/${LAIA.accountId}`);
});
