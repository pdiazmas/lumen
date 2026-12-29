import { colors } from '@lumen/ui';
import { router } from 'expo-router';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen } from '@/testing/render';
import { parseCompiledPillars } from '@/pillars/registry';
import { usePreferences } from '@/state/preferences';
import { flat, routes, signedIn, signedOut } from '@/testing/router';

describe('Pilares compilados (TRV-18)', () => {
  test('sin LUMEN_PILLARS están todos; con lista, solo los listados', () => {
    expect(parseCompiledPillars(undefined)).toEqual([
      'social',
      'banco',
      'trabajo',
      'citas',
      'comida',
      'tienda',
    ]);
    expect(parseCompiledPillars('citas,social')).toEqual(['social', 'citas']);
  });
});

describe('Esqueleto de la app (TRV-01)', () => {
  beforeEach(signedIn);
  afterEach(() => {
    usePreferences.getState().setLanguage('es');
    usePreferences.setState({ theme: 'dark' });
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

  test('la barra enseña cuatro pestañas alrededor del botón central; el resto se abre desde él', async () => {
    compileWith();
    await renderRouter(routes(), { initialUrl: '/inicio' });
    // Solo las pestañas de la barra inferior: un pilar abierto añade las suyas arriba.
    const tabs = () =>
      screen.getAllByTestId(/^tab-(?!center)/).map((t) => t.props.accessibilityLabel);
    expect(tabs()).toEqual(['Inicio', 'Social', 'Mensajes', 'Tienda']);
    expect(screen.getByRole('tab', { name: 'Inicio' }).props.accessibilityState.selected).toBe(
      true,
    );
    // Lo que no cabe está en «Más», junto con lo de la cuenta: Comida, la primera.
    await fireEvent.press(screen.getByRole('button', { name: 'Más de LUMEN' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Comida' }));
    expect(screen).toHavePathname('/comida');
    expect(screen.getByRole('button', { name: 'A domicilio' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Más de LUMEN' }));
    expect(screen.getByRole('button', { name: 'Trabajo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ajustes' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Citas' }));
    expect(screen).toHavePathname('/citas');
    // Los huecos de la barra son fijos: abrir otro pilar desde «Más» no mueve ninguno.
    expect(tabs()).toEqual(['Inicio', 'Social', 'Mensajes', 'Tienda']);
  });

  test('con LUMEN_PILLARS=social,tienda la barra solo muestra los activos', async () => {
    compileWith('social,tienda');
    await renderRouter(routes(), { initialUrl: '/inicio' });
    const tabs = screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel);
    expect(tabs).toEqual(['Inicio', 'Social', 'Mensajes', 'Tienda']);
  });

  test('la edición pública no nombra lo que no lleva', async () => {
    compileWith('social,tienda');
    await renderRouter(routes(), { initialUrl: '/buscar' });
    expect(screen.getByText('Encuentra personas y productos')).toBeTruthy();
    await act(() => router.push('/ajustes'));
    expect(screen.getByText('Qué ve de ti cada modo: Social')).toBeTruthy();
  });

  test('tema claro y cambio de idioma desde Idioma y apariencia', async () => {
    await renderRouter(routes(), { initialUrl: '/ajustes/idioma' });
    await fireEvent.press(screen.getByRole('button', { name: 'Claro' }));
    expect(screen.getByRole('button', { name: 'Claro' }).props.accessibilityState.selected).toBe(
      true,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Català' }));
    expect(screen.getByText('Idioma i aparença')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Enrere' })).toBeTruthy();
  });

  test('sin sesión, la app vuelve a la bienvenida', async () => {
    signedOut();
    await renderRouter(routes(), { initialUrl: '/inicio' });
    expect(screen).toHavePathname('/');
  });
});
