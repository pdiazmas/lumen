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
}

export function makeTheme(name: ThemeName, allowFontScaling = true): Theme {
  return { name, colors: colors[name], shadowSheet: shadowSheet[name], allowFontScaling };
}

const ThemeContext = createContext<Theme>(makeTheme('dark'));

/** Oscuro primero: si el sistema no dice nada, LUMEN usa el tema oscuro. */
export function ThemeProvider({
  preference = 'dark',
  allowFontScaling = true,
  children,
}: {
  preference?: ThemePreference;
  allowFontScaling?: boolean;
  children: ReactNode;
}) {
  const system = useColorScheme();
  const name: ThemeName =
    preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;
  const theme = useMemo(() => makeTheme(name, allowFontScaling), [name, allowFontScaling]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
