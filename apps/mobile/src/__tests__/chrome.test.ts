import { Animated } from 'react-native';
import { chromeScrollTracker, showChrome } from '@/shell/chrome';
import { useSystemAccessibility } from '@/state/systemAccessibility';

const VIEWPORT = 600;
const CONTENT = 4000;

describe('Menús que se pliegan al desplazar', () => {
  const moves: number[] = [];
  let track: ReturnType<typeof chromeScrollTracker>;
  const scroll = (...ys: number[]) => ys.forEach((y) => track(y, VIEWPORT, CONTENT));
  /** Deja pasar la animación y el margen en que no se escucha el desplazamiento. */
  const settle = () => {
    now += 400;
  };
  /** Reloj propio: sigue entre pruebas, como el estado de los menús. */
  let now = 1_000_000;

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(Animated, 'timing').mockImplementation((_value, config) => {
      // Cada movimiento anima dos valores (arriba y barra de abajo): se cuenta una vez.
      if (!config.useNativeDriver) moves.push(config.toValue as number);
      return { start: jest.fn() } as unknown as Animated.CompositeAnimation;
    });
    settle();
    showChrome();
    settle();
    moves.length = 0;
    track = chromeScrollTracker();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('se esconden al bajar un tramo seguido y vuelven al subir', () => {
    scroll(30, 60, 75);
    expect(moves).toEqual([]);
    scroll(90);
    expect(moves).toEqual([0]);
    settle();
    scroll(160, 150, 140);
    expect(moves).toEqual([0]);
    scroll(130);
    expect(moves).toEqual([0, 1]);
  });

  test('un temblor del dedo no los mueve', () => {
    scroll(100);
    settle();
    scroll(500, 510, 504, 514, 508, 518, 512, 522, 516);
    expect(moves).toEqual([0]);
  });

  test('mientras se pliegan no se escucha: el cambio de alto no los hace rebotar', () => {
    scroll(100, 150);
    expect(moves).toEqual([0]);
    // La lista se recoloca mientras dura la animación.
    scroll(120, 90, 150);
    expect(moves).toEqual([0]);
    settle();
    // Y lo recorrido entre tanto no cuenta al volver a escuchar.
    scroll(140, 130);
    expect(moves).toEqual([0]);
  });

  test('el rebote del final no los toca y arriba del todo siempre se ven', () => {
    scroll(3000, 3200);
    expect(moves).toEqual([0]);
    settle();
    // Se pasa del final (3400) y la lista vuelve sola a su sitio: no es el dedo subiendo.
    scroll(3380, 3460, 3430, 3400);
    expect(moves).toEqual([0]);
    // Desde el final, un tirón corto hacia arriba ya los trae.
    scroll(3385, 3370);
    expect(moves).toEqual([0, 1]);
    settle();
    scroll(0);
    expect(moves).toEqual([0, 1]);
  });

  test('con poco que desplazar no se esconden', () => {
    [100, 150, 200].forEach((y) => track(y, VIEWPORT, VIEWPORT + 300));
    expect(moves).toEqual([]);
  });

  test('volver arriba del todo mientras se pliegan los enseña: no llegará otro evento', () => {
    scroll(100);
    now += 200;
    scroll(40, 0);
    settle();
    expect(moves).toEqual([0, 1]);
  });

  test('con lector de pantalla no se esconden, y al encenderlo vuelven (ACC-05)', () => {
    scroll(100);
    settle();
    useSystemAccessibility.setState({ screenReader: true });
    expect(moves).toEqual([0, 1]);
    settle();
    scroll(200, 400);
    expect(moves).toEqual([0, 1]);
    useSystemAccessibility.setState({ screenReader: false });
  });
});
