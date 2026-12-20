import { colors } from '@lumen/ui';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { parseCompiledPillars } from '@/pillars/registry';
import { flat, routes, signedIn, signedOut } from '@/testing/router';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'es-ES' }] }));

describe('Pilares compilados (TRV-18)', () => {
  test('sin LUMEN_PILLARS están todos; con lista, solo los listados', () => {
    expect(parseCompiledPillars(undefined)).toEqual([
      'social',
      'banco',
      'trabajo',
      'citas',
      'comida',
    ]);
    expect(parseCompiledPillars('citas,social')).toEqual(['social', 'citas']);
  });
});

describe('Esqueleto de la app (TRV-01)', () => {
  beforeEach(signedIn);
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_LUMEN_PILLARS;
  });

  test('bienvenida con una sola acción ámbar y aviso de mayores de edad', async () => {
    signedOut();
    await renderRouter(routes(), { initialUrl: '/' });
    expect(screen.getByText('Todo tu día, en un solo sitio')).toBeTruthy();
    expect(screen.getByText('Solo para mayores de 18 años.')).toBeTruthy();
    const amber = screen
      .getAllByRole('button')
      .filter((b) => flat(b).backgroundColor === colors.dark.brand);
    expect(amber).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(screen).toHavePathname('/registro');
  });

  test('barra de pilares con Inicio y los cinco pilares en alpha', async () => {
    await renderRouter(routes(), { initialUrl: '/inicio' });
    const tabs = screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel);
    expect(tabs).toEqual(['Inicio', 'Social', 'Banco', 'Trabajo', 'Citas', 'Comida']);
    expect(screen.getByRole('tab', { name: 'Inicio' }).props.accessibilityState.selected).toBe(
      true,
    );
    await fireEvent.press(screen.getByRole('tab', { name: 'Citas' }));
    expect(screen).toHavePathname('/citas');
    expect(screen.getByText('Citas se está construyendo')).toBeTruthy();
  });

  test('con LUMEN_PILLARS=social,citas la barra solo muestra los activos', async () => {
    process.env.EXPO_PUBLIC_LUMEN_PILLARS = 'social,citas';
    await renderRouter(routes(), { initialUrl: '/inicio' });
    const tabs = screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel);
    expect(tabs).toEqual(['Inicio', 'Social', 'Citas']);
  });

  test('tema claro y cambio de idioma desde Idioma y apariencia', async () => {
    await renderRouter(routes(), { initialUrl: '/ajustes/idioma' });
    await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));
    expect(screen.getByRole('radio', { name: 'Claro' }).props.accessibilityState.checked).toBe(
      true,
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Català' }));
    expect(screen.getByText('Idioma i aparença')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inici' })).toBeTruthy();
  });

  test('sin sesión, la app vuelve a la bienvenida', async () => {
    signedOut();
    await renderRouter(routes(), { initialUrl: '/inicio' });
    expect(screen).toHavePathname('/');
  });
});
