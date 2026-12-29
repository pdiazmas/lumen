import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor, within } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { router } from 'expo-router';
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

test('en Inicio, que no tiene secciones, los pilares van abajo', async () => {
  compileWith();
  await renderRouter(routes(), { initialUrl: '/inicio' });
  expect(screen.getAllByTestId('tab-inicio')).toHaveLength(1);
  expect(floating().some(inside('tab-inicio'))).toBe(false);
  await fireEvent.press(screen.getByTestId('tab-tienda'));
  expect(screen).toHavePathname('/tienda');
  expect(floating().some(inside('tab-inicio'))).toBe(true);
});

test('el resalte va detrás de la sección abierta', async () => {
  await renderRouter(routes(), { initialUrl: '/comida/carrito' });
  const bar = screen.getByLabelText('Secciones de Comida');
  // 10 pt son el aire y el borde de la cápsula: cada pestaña mide 80, y el carrito es la tercera.
  await fireEvent(bar, 'layout', { nativeEvent: { layout: { width: 330 } } });
  const highlight = within(bar).getByTestId('highlight');
  expect(highlight).toHaveStyle({ width: '25%', transform: [{ translateX: 160 }] });
});

test('la barra de pilares va dentro de su pantalla, con el pilar resaltado sin medir nada', async () => {
  compileWith();
  await renderRouter(routes(), { initialUrl: '/tienda' });
  // Va dentro para entrar y salir con ella, también al deslizar para volver: la de debajo la conserva.
  await act(async () => router.push('/tienda/comprar'));
  expect(screen.queryByTestId('tab-inicio')).toBeNull();
  expect(screen.getAllByTestId('tab-inicio', { includeHiddenElements: true })).toHaveLength(1);
  await act(async () => router.back());
  // El botón del centro ocupa el tercer hueco de los cinco, y la Tienda, el último.
  const highlight = within(screen.getByLabelText('Pilares')).getByTestId('highlight');
  expect(highlight).toHaveStyle({ left: '80%', width: '20%' });
});

test('en un detalle siguen las secciones, con la de origen marcada, y no hay barra de pilares', async () => {
  await renderRouter(routes(), { initialUrl: '/comida' });
  await fireEvent.press(screen.getByTestId('section-orders'));
  await act(async () => router.push('/comida/reservas'));
  expect(screen.queryByTestId('tab-inicio')).toBeNull();
  expect(selected()).toEqual(['section-orders']);
  await fireEvent.press(screen.getByTestId('section-cart'));
  expect(screen).toHavePathname('/comida');
  expect(selected()).toEqual(['section-cart']);
  expect(screen.getByTestId('tab-inicio')).toBeTruthy();
});

test('Reels marca su pestaña y desde él se pasa a otra sección', async () => {
  await renderRouter(routes(), { initialUrl: '/social' });
  await fireEvent.press(screen.getByTestId('section-reels'));
  expect(screen).toHavePathname('/social/reels');
  expect(selected()).toEqual(['section-reels']);
  await fireEvent.press(screen.getByTestId('section-profile'));
  expect(screen).toHavePathname('/social');
  expect(selected()).toEqual(['section-profile']);
});

test('al llegar de fuera a un detalle no se marca ninguna sección', async () => {
  await renderRouter(routes(), { initialUrl: '/social/perfil/laia' });
  expect(selected()).toEqual([]);
  await fireEvent.press(screen.getByTestId('section-explore'));
  expect(screen).toHavePathname('/social/explorar');
});

test('con lector de pantalla, el título va antes que la página, no encima (USO-05)', async () => {
  useSystemAccessibility.setState({ screenReader: true });
  await renderRouter(routes(), { initialUrl: '/comida' });
  expect(floating()).toHaveLength(0);
  expect(screen.getAllByRole('tab')[0]!.props.testID).toBe('tab-inicio');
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
