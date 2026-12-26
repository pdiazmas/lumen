import { orbitaSkin, ThemeProvider } from '@lumen/ui';
import type { ComponentType, ReactNode } from 'react';
import { usePreferences } from '@/state/preferences';
import { DarkTheme } from './DarkTheme';
import { FailureNote } from './FailureNote';
import { LightStatusBar } from './LightStatusBar';
import { useAccessibility } from '@/state/systemAccessibility';

/**
 * Social lleva el diseño de Órbita: su paleta (clara u oscura según el tema elegido), Inter y Space
 * Grotesk, sus iconos y sus controles. El resto de LUMEN sigue con el sistema monocromo.
 */
export function SocialTheme({ children }: { children: ReactNode }) {
  const theme = usePreferences((s) => s.theme);
  const allowFontScaling = usePreferences((s) => s.systemTextSize);
  const accessibility = useAccessibility();
  return (
    <ThemeProvider
      preference={theme}
      skin={orbitaSkin}
      allowFontScaling={allowFontScaling}
      {...accessibility}
    >
      {children}
    </ThemeProvider>
  );
}

/** Una pantalla de Social: la misma, con el diseño de Órbita. */
export function socialScreen<P extends object>(Screen: ComponentType<P>) {
  function SocialScreen(props: P) {
    return (
      <SocialTheme>
        <Screen {...props} />
        <FailureNote />
      </SocialTheme>
    );
  }
  SocialScreen.displayName = `Social(${Screen.displayName ?? Screen.name})`;
  return SocialScreen;
}

/** Fotos y vídeos a pantalla completa y los pasos de crear: siempre sobre oscuro, con cualquier tema. */
export function darkScreen<P extends object>(Screen: ComponentType<P>) {
  function DarkScreen(props: P) {
    return (
      <DarkTheme>
        <LightStatusBar />
        <Screen {...props} />
      </DarkTheme>
    );
  }
  DarkScreen.displayName = `Dark(${Screen.displayName ?? Screen.name})`;
  return socialScreen(DarkScreen);
}
