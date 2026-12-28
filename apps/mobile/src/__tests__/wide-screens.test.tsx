/** Girar una tableta, desplegar un plegable o estrechar la ventana (R8-02 a R8-04). */
import { AppState, Dimensions, ScrollView, StyleSheet } from 'react-native';
import { renderRouter as renderWithFakeTimers } from 'expo-router/testing-library';
import { centerApi } from '@/center/api';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => mockInsets,
}));
const window = Dimensions.get('window');
const widen = (width: number) => act(() => Dimensions.set({ window: { ...window, width } }));

beforeEach(() => {
  compileWith();
  signedIn();
  mockServer({});
});
afterEach(async () => {
  jest.useRealTimers();
  await widen(window.width);
});

test('al cambiar el ancho, la sección abierta se vuelve a colocar', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  await fireEvent.press(screen.getByTestId('section-cart'));
  const scrollTo = jest.spyOn(ScrollView.prototype as never, 'scrollTo' as never).mockClear();
  await widen(840);
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 2 * 840, animated: false });
});

test('pasar a la vista de ordenador y volver no borra lo que se escribía', async () => {
  await renderRouter(routes(), { initialUrl: '/buscar' });
  await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), 'laia');
  await widen(1280);
  expect(screen.getByTestId('nav-comida')).toBeTruthy();
  expect(screen.getByDisplayValue('laia')).toBeTruthy();
  await widen(800);
  expect(screen.getByTestId('tab-center')).toBeTruthy();
  expect(screen.getByDisplayValue('laia')).toBeTruthy();
});

test('en la vista de ordenador sigue la sección que se veía, y el menú lleva a la de la ruta', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  await fireEvent.press(screen.getByTestId('section-cart'));
  await widen(1280);
  expect(await screen.findByText('Tu carrito está vacío')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('nav-/comida'));
  expect(screen.queryByText('Tu carrito está vacío')).toBeNull();
});

test('en una tableta en apaisado nada queda bajo la hora y la batería', async () => {
  mockInsets.top = 28;
  await widen(1280);
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  const menu = screen.getByLabelText('Principal');
  const { paddingTop } = StyleSheet.flatten(menu.props.contentContainerStyle);
  expect(paddingTop).toBeGreaterThanOrEqual(28);
});

test.each([390, 1280])('a %i de ancho se pregunta por los avisos cada 45 s', async (width) => {
  AppState.currentState = 'active';
  const notices = jest
    .spyOn(centerApi, 'notices')
    .mockReset()
    .mockResolvedValue({ notices: [], unread: 0, newest: null });
  await widen(width);
  await renderWithFakeTimers(routes(), { initialUrl: '/ajustes' });
  await act(async () => void (await jest.advanceTimersByTimeAsync(90_000)));
  expect(notices).toHaveBeenCalledTimes(3);
  notices.mockRestore();
});

test('la órbita abierta al ensanchar no reaparece sola al estrechar', async () => {
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  await fireEvent.press(screen.getByTestId('tab-center'));
  expect(screen.getByText('Mensajes')).toBeTruthy();
  await widen(1280);
  await widen(390);
  expect(screen.queryByText('Mensajes')).toBeNull();
});
