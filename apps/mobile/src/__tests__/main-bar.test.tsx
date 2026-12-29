import { Dimensions, ScrollView } from 'react-native';
import { useUnreadChats } from '@/messaging/state';
import { fireEvent, renderRouter, screen } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

jest.mock('@/messaging/state', () => ({
  ...jest.requireActual('@/messaging/state'),
  useUnreadChats: jest.fn(() => 0),
}));
type Node = { props: Record<string, unknown> };

beforeEach(() => {
  signedIn();
  mockServer({});
});

test('en una llamada no hay barra de pilares', async () => {
  await renderRouter(
    { ...routes(), '(pilares)/llamada/[id]': () => null },
    { initialUrl: '/llamada/1' },
  );
  expect(screen).toHavePathname('/llamada/1');
  expect(screen.queryByTestId('tab-center')).toBeNull();
});

test('con un chat sin leer, la pestaña de Mensajes lo marca y lo dice; el botón central, no', async () => {
  jest.mocked(useUnreadChats).mockReturnValue(1);
  await renderRouter(routes(), { initialUrl: '/comida' });
  const tab = screen.getByRole('tab', { name: 'Mensajes, 1 conversación sin leer' });
  expect(tab.props.testID).toBe('tab-mensajes');
  expect(screen.queryByTestId('tab-center-dot')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Más de LUMEN' }));
  expect(screen.queryByRole('button', { name: /^Mensajes/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Comida' })).toBeTruthy();
});

test('Mensajes se abre desde su pestaña y queda marcada', async () => {
  jest.mocked(useUnreadChats).mockReturnValue(0);
  await renderRouter(routes(), { initialUrl: '/inicio' });
  await fireEvent.press(screen.getByTestId('tab-mensajes'));
  expect(screen).toHavePathname('/mensajes');
  expect(screen.getByTestId('tab-mensajes').props['aria-current']).toBe('page');
  expect(screen.getByTestId('tab-center').props.accessibilityState.selected).toBeFalsy();
});

test('una sección abierta por su ruta se coloca al medirse, no en la primera', async () => {
  await renderRouter(routes(), { initialUrl: '/comida/carrito' });
  const pager = screen.root!.queryAll((n: Node) => n.props.pagingEnabled === true, {} as never)[0]!;
  const scrollTo = jest.spyOn(ScrollView.prototype as never, 'scrollTo' as never).mockClear();
  await fireEvent(pager, 'layout', { nativeEvent: { layout: { height: 600 } } });
  const x = 2 * Dimensions.get('window').width;
  expect(scrollTo).toHaveBeenCalledWith({ x, animated: false });
});

test('una sección abierta desde fuera del pilar lleva flecha; las demás, no', async () => {
  await renderRouter(routes(), { initialUrl: '/comida?volver=1' });
  const arrows = () => screen.queryAllByRole('button', { name: 'Atrás' }).length;
  expect(arrows()).toBe(1);
  await fireEvent.press(screen.getByTestId('section-cart'));
  expect(arrows()).toBe(0);
});

test.each(['/seguridad', '/ayuda'])(
  'en %s, que se abre desde Ajustes, el sitio de la barra es de la cabecera con la flecha',
  async (initialUrl) => {
    await renderRouter(routes(), { initialUrl });
    expect(screen.queryByTestId('tab-center')).toBeNull();
    expect(screen.getByRole('button', { name: 'Atrás' })).toBeTruthy();
  },
);
