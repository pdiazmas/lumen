import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { colors, shadowSheet, type Colors, type ThemeName } from './tokens';

export type ThemePreference = ThemeName | 'system';

export interface Theme {
  name: ThemeName;
  colors: Colors;
  shadowSheet: string;
  /** Respetar el tamaño de texto del sistema, hasta un 200 % (NFR-13). */
  allowFontScaling: boolean;
  /** Texto en negrita (TRV-10). */
  boldText: boolean;
  /** Sin animaciones ni vídeos que empiecen solos (TRV-10). */
  reduceMotion: boolean;
}

/** Opciones de accesibilidad de la persona (m-trv-accesibilidad). */
export interface AccessibilityOptions {
  allowFontScaling?: boolean;
  highContrast?: boolean;
  boldText?: boolean;
  reduceMotion?: boolean;
}

/**
 * Alto contraste: los textos secundarios pasan a ser como el principal y los bordes, fuertes. Así
 * todo el texto supera 7:1 (WCAG AAA) sin cambiar el monocromo de LUMEN.
 */
function highContrast(base: Colors): Colors {
  return {
    ...base,
    inkMuted: base.ink,
    inkSubtle: base.ink,
    border: base.borderStrong,
    borderStrong: base.ink,
  };
}

export function makeTheme(name: ThemeName, options: AccessibilityOptions = {}): Theme {
  const { allowFontScaling = true, boldText = false, reduceMotion = false } = options;
  return {
    name,
    colors: options.highContrast ? highContrast(colors[name]) : colors[name],
    shadowSheet: shadowSheet[name],
    allowFontScaling,
    boldText,
    reduceMotion,
  };
}

const ThemeContext = createContext<Theme>(makeTheme('dark'));

/** Oscuro primero: si el sistema no dice nada, LUMEN usa el tema oscuro. */
export function ThemeProvider({
  preference = 'dark',
  allowFontScaling = true,
  highContrast = false,
  boldText = false,
  reduceMotion = false,
  children,
}: AccessibilityOptions & { preference?: ThemePreference; children: ReactNode }) {
  const system = useColorScheme();
  const name: ThemeName =
    preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;
  const theme = useMemo(
    () => makeTheme(name, { allowFontScaling, highContrast, boldText, reduceMotion }),
    [name, allowFontScaling, highContrast, boldText, reduceMotion],
  );
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
