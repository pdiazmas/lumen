import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native';

beforeEach(() => {
  signedIn();
  mockServer({});
});
const selected = () =>
  screen
    .getAllByTestId(/^section-/)
    .filter((t) => t.props.accessibilityState.selected)
    .map((t) => t.props.testID);
type TestInstance = NonNullable<typeof screen.root>;
type Node = { props: Record<string, unknown>; parent: Node | null };
/** El paginador: el primer desplazable horizontal que envuelve una página. */
const pager = () =>
  screen.root!.queryAll((n: Node) => n.props.pagingEnabled === true, {} as never)[0]!;
/** Las páginas: los hijos directos del desplazable, a lo ancho de la pantalla. */
const pages = () =>
  screen.root!.queryAll((n: Node) => {
    const style = n.props.style as { width?: number; height?: string } | undefined;
    return style?.width === Dimensions.get('window').width && style.height === '100%';
  }, {} as never);
const at = (x: number) => ({ nativeEvent: { contentOffset: { x, y: 0 } } });

test('tocar una pestaña cambia de sección sin salir de la ruta, y la oculta no la oye el lector', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  expect(selected()).toEqual(['section-restaurants']);
  await fireEvent.press(screen.getByTestId('section-addresses'));
  expect(selected()).toEqual(['section-addresses']);
  const heard = pages().map((p) => p.props.importantForAccessibility === 'auto');
  expect(heard).toEqual([false, false, false, true]);
});

test('una sección aparte (crear) se abre a pantalla completa y no cambia la pestaña marcada', async () => {
  await renderRouter(routes(), { initialUrl: '/social' });
  await fireEvent.press(screen.getByTestId('section-create'));
  expect(screen).toHavePathname('/social/crear');
});

test('arrastrar monta las páginas vecinas y al soltar marca la que queda a la vista', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  const { width } = Dimensions.get('window');
  const filled = () => pages().filter((p) => p.children.length > 0).length;
  expect(filled()).toBe(1);
  await fireEvent(pager(), 'scrollBeginDrag', at(0));
  expect(filled()).toBe(4);
  await fireEvent(pager(), 'momentumScrollEnd', at(width * 2));
  expect(selected()).toEqual(['section-cart']);
});

test('llegar a otra página sin arrastrar (gesto del lector de pantalla) también la monta', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  const { width } = Dimensions.get('window');
  await fireEvent(pager(), 'momentumScrollEnd', at(width));
  expect(selected()).toEqual(['section-orders']);
  expect(pages()[1]!.children.length).toBeGreaterThan(0);
});

/** Cabeceras y barras pintadas sobre el cuerpo de la pantalla. */
const floating = () =>
  screen.root!.queryAll((n: Node) => {
    const { position, zIndex } = StyleSheet.flatten(n.props.style as ViewStyle) ?? {};
    return position === 'absolute' && !!zIndex;
  }, {} as never);
const inside = (testID: string) => (root: TestInstance) =>
  root.queryAll((n: Node) => n.props.testID === testID, {} as never).length > 0;

test('los pilares van arriba, antes que la página, y las secciones, abajo', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  const tabs = screen.getAllByRole('tab').map((tab) => tab.props.testID as string);
  expect(tabs[0]).toBe('tab-inicio');
  expect(tabs.at(-1)).toBe('section-addresses');
  expect(floating().some(inside('tab-inicio'))).toBe(true);
  expect(floating().some(inside('section-addresses'))).toBe(false);
});

test('con lector de pantalla, el título va antes que la página, no encima (USO-05)', async () => {
  useSystemAccessibility.setState({ screenReader: true });
  await renderRouter(routes(), { initialUrl: '/comida' });
  // Solo queda superpuesta la barra de pilares, que se lee antes que la pantalla.
  expect(floating()).toHaveLength(1);
  expect(floating().every(inside('tab-inicio'))).toBe(true);
  await act(async () => useSystemAccessibility.setState({ screenReader: false }));
});

test('en Citas no se desliza con el dedo', async () => {
  await renderRouter(routes(), { initialUrl: '/citas' });
  expect(pager().props.scrollEnabled).toBe(false);
});

test('al volver a una sección se vuelve a cargar lo que enseña', async () => {
  const calls = mockServer({});
  const asked = () => calls.filter(({ path }) => path === '/v1/comida/orders').length;
  await renderRouter(routes(), { initialUrl: '/comida' });
  // Restaurantes también los pide, para enseñar el pedido en curso.
  await waitFor(() => expect(asked()).toBe(1));
  await fireEvent.press(screen.getByTestId('section-orders'));
  await waitFor(() => expect(asked()).toBe(2));
  await fireEvent.press(screen.getByTestId('section-restaurants'));
  await waitFor(() => expect(asked()).toBe(3));
  await fireEvent.press(screen.getByTestId('section-orders'));
  await waitFor(() => expect(asked()).toBe(4));
});
