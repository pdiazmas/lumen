import { ThemeProvider } from '@lumen/ui';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { Dimensions, StyleSheet } from 'react-native';
import { i18n } from '@/shell/i18n';
import { OrbitMenu, orbit } from '@/shell/OrbitMenu';
import { useSystemAccessibility } from '@/state/systemAccessibility';

const ITEMS = [
  { key: 'banco', label: 'Banco', icon: 'banco' as const },
  { key: 'citas', label: 'Citas', icon: 'citas' as const },
  { key: 'trabajo', label: 'Trabajo', icon: 'trabajo' as const },
  { key: 'mensajes', label: 'Mensajes', icon: 'chat' as const },
  { key: 'notificaciones', label: 'Notificaciones', icon: 'notificacion' as const },
  { key: 'buscar', label: 'Buscar', icon: 'buscar' as const },
  { key: 'ajustes', label: 'Ajustes', icon: 'ajustes' as const },
];
const onSelect = jest.fn();
const onClose = jest.fn();
const open = (reduceMotion = false) =>
  render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider reduceMotion={reduceMotion}>
        <OrbitMenu title="Más de LUMEN" items={ITEMS} onSelect={onSelect} onClose={onClose} />
      </ThemeProvider>
    </I18nextProvider>,
  );
// La letra de la prueba es el doble de la normal, y con ella el menú es una lista.
const window = Dimensions.get('window');
const letter = (fontScale: number) => Dimensions.set({ window: { ...window, fontScale } });
beforeEach(() => {
  jest.clearAllMocks();
  letter(1);
});
afterAll(() => Dimensions.set({ window }));

/** Centro de cada burbuja, ya colocada: su marco y el desplazamiento animado. */
function spot(key: string) {
  type Placed = { left: number; width: number; position?: string; transform: object[] };
  const styleOf = (node: typeof bubble) => (StyleSheet.flatten(node.props.style) ?? {}) as Placed;
  let bubble = screen.getByTestId(`orbit-${key}`).parent!;
  while (styleOf(bubble).position !== 'absolute') bubble = bubble.parent!;
  const { left, width, transform } = styleOf(bubble);
  const move = Object.assign({}, ...transform) as { translateX: number; translateY: number };
  return { left: left + move.translateX, width, ...move };
}

test('cada burbuja abre lo suyo y el centro cierra', async () => {
  await open();
  for (const item of ITEMS) await fireEvent.press(screen.getByRole('button', { name: item.label }));
  expect(onSelect.mock.calls.map(([k]) => k)).toEqual(ITEMS.map((i) => i.key));
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('orbit-close'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('con «reducir movimiento» salen ya colocadas en su sitio', async () => {
  await open(true);
  const { width, height } = Dimensions.get('window');
  const r = Math.min(150, width / 2 - 44 - 8, height / 2 - 60);
  const places = orbit(ITEMS.length, r);
  ITEMS.forEach((item, i) => {
    const at = spot(item.key);
    expect({ x: at.translateX, y: at.translateY }).toEqual(places[i]);
  });
});

test('ninguna etiqueta se sale por los lados en la pantalla de la prueba', async () => {
  await open(true);
  const { width } = Dimensions.get('window');
  for (const item of ITEMS) {
    const at = spot(item.key);
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.left + at.width).toBeLessThanOrEqual(width);
  }
});

test.each([360, 375, 390, 430])(
  'con siete opciones a %i px de ancho, el nombre de una no pisa a otra',
  (width) => {
    const places = orbit(7, Math.min(150, width / 2 - 44 - 8));
    /** Dos cajas centradas en x que empiezan a una altura: ¿se tocan? */
    const touch = (a: { x: number; top: number; width: number; height: number }, b: typeof a) =>
      Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
      a.top < b.top + b.height &&
      b.top < a.top + a.height;
    const circle = ({ x, y }: { x: number; y: number }) => ({
      x,
      top: y - 30,
      width: 60,
      height: 60,
    });
    const name = ({ x, y }: { x: number; y: number }) => ({
      x,
      top: y + 34,
      width: 88,
      height: 16,
    });
    places.forEach((a, i) =>
      places.forEach((b, j) => {
        if (i === j) return;
        expect(touch(name(a), circle(b)) || touch(name(a), name(b))).toBe(false);
      }),
    );
  },
);

test.each([
  ['lector de pantalla', true, 1],
  ['letra muy grande', false, 2],
])(
  'con %s son las mismas opciones en una lista, en su orden (ACC-06)',
  async (_, screenReader, fontScale) => {
    useSystemAccessibility.setState({ screenReader });
    letter(fontScale);
    await open();
    expect(screen.queryByTestId('orbit-close')).toBeNull();
    for (const item of ITEMS)
      await fireEvent.press(screen.getByRole('button', { name: item.label }));
    expect(onSelect.mock.calls.map(([k]) => k)).toEqual(ITEMS.map((i) => i.key));
    useSystemAccessibility.setState({ screenReader: false });
  },
);
