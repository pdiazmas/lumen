import { colors, ThemeProvider } from '@lumen/ui';
import { Slot } from 'expo-router';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { parseCompiledPillars } from '@/pillars/registry';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'es-ES' }] }));

function Providers({ children }: { children: ReactNode }) {
  const { i18n } = require('@/shell/i18n');
  const { usePreferences } = require('@/state/preferences');
  const theme = usePreferences((s: { theme: 'dark' | 'light' | 'system' }) => s.theme);
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider preference={theme}>{children}</ThemeProvider>
    </I18nextProvider>
  );
}

function routes() {
  const { AppShell } = require('@/shell/AppShell');
  return {
    _layout: () => (
      <Providers>
        <Slot />
      </Providers>
    ),
    index: require('@/app/index').default,
    '(pilares)/_layout': AppShell,
    '(pilares)/inicio': require('@/app/(pilares)/inicio').default,
    '(pilares)/ajustes': require('@/app/(pilares)/ajustes').default,
    '(pilares)/social': require('@/app/(pilares)/social').default,
    '(pilares)/banco': require('@/app/(pilares)/banco').default,
    '(pilares)/trabajo': require('@/app/(pilares)/trabajo').default,
    '(pilares)/citas': require('@/app/(pilares)/citas').default,
    '(pilares)/comida': require('@/app/(pilares)/comida').default,
  };
}

const flat = (el: { props: { style?: unknown } }) =>
  StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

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
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_LUMEN_PILLARS;
  });

  test('bienvenida con una sola acción ámbar y aviso de mayores de edad', async () => {
    await renderRouter(routes(), { initialUrl: '/' });
    expect(screen.getByText('Todo tu día, en un solo sitio')).toBeTruthy();
    expect(screen.getByText('Solo para mayores de 18 años.')).toBeTruthy();
    const amber = screen
      .getAllByRole('button')
      .filter((b) => flat(b).backgroundColor === colors.dark.brand);
    expect(amber).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(screen).toHavePathname('/inicio');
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
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));
    expect(screen.getByRole('radio', { name: 'Claro' }).props.accessibilityState.checked).toBe(
      true,
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Català' }));
    expect(screen.getByText('Idioma i aparença')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inici' })).toBeTruthy();
  });
});
