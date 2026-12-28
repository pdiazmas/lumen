import { ThemeProvider } from '@lumen/ui';
import type { ReactNode } from 'react';
import { usePreferences } from '@/state/preferences';
import { useAccessibility } from '@/state/systemAccessibility';

/**
 * Fotos y vídeos a pantalla completa van siempre sobre oscuro, sea cual sea el tema, con las
 * opciones de accesibilidad de la persona.
 */
export function DarkTheme({ children }: { children: ReactNode }) {
  const allowFontScaling = usePreferences((s) => s.systemTextSize);
  const accessibility = useAccessibility();
  return (
    <ThemeProvider preference="dark" allowFontScaling={allowFontScaling} {...accessibility}>
      {children}
    </ThemeProvider>
  );
}
