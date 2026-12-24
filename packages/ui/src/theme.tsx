import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import type { ActiveSkin, Skin } from './skin';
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
  /** Piel de la parte de la app en la que se está (Social lleva la de Órbita). */
  skin?: ActiveSkin;
  /** La piel entera, para que un tema anidado (fotos sobre oscuro) la conserve. */
  skinSource?: Skin;
}

/** Opciones de accesibilidad de la persona (m-trv-accesibilidad). */
export interface AccessibilityOptions {
  allowFontScaling?: boolean;
  highContrast?: boolean;
  boldText?: boolean;
  reduceMotion?: boolean;
}

/** Los colores de estado, un tono más allá: los de siempre se quedan entre 4,5:1 y 6:1. */
const STRONG_STATUS: Record<ThemeName, Partial<Colors>> = {
  light: { success: '#004D33', danger: '#7A1009', warning: '#5A3500', info: '#0E3A8A' },
  dark: { danger: '#FF9A90' },
};

/**
 * Alto contraste: los textos secundarios pasan a ser como el principal y los bordes, fuertes. Así
 * todo el texto supera 7:1 (WCAG AAA) sin cambiar el monocromo de LUMEN.
 */
function highContrast(base: Colors, name: ThemeName): Colors {
  return {
    ...base,
    ...STRONG_STATUS[name],
    inkMuted: base.ink,
    inkSubtle: base.ink,
    border: base.borderStrong,
    borderStrong: base.ink,
  };
}

export function makeTheme(name: ThemeName, options: AccessibilityOptions = {}, skin?: Skin): Theme {
  const { allowFontScaling = true, boldText = false, reduceMotion = false } = options;
  const base = (skin?.colors ?? colors)[name];
  return {
    name,
    colors: options.highContrast ? highContrast(base, name) : base,
    shadowSheet: shadowSheet[name],
    allowFontScaling,
    boldText,
    reduceMotion,
    skin: skin && activeSkin(skin, name),
    skinSource: skin,
  };
}

function activeSkin({ colors: _colors, extras, ...rest }: Skin, name: ThemeName): ActiveSkin {
  return { ...rest, ...extras[name] };
}

const ThemeContext = createContext<Theme>(makeTheme('dark'));

/** Oscuro primero: si el sistema no dice nada, LUMEN usa el tema oscuro. */
export function ThemeProvider({
  preference = 'dark',
  allowFontScaling = true,
  highContrast = false,
  boldText = false,
  reduceMotion = false,
  skin,
  children,
}: AccessibilityOptions & { preference?: ThemePreference; skin?: Skin; children: ReactNode }) {
  const system = useColorScheme();
  const inherited = useContext(ThemeContext).skinSource;
  const used = skin ?? inherited;
  const name: ThemeName =
    preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;
  const theme = useMemo(
    () => makeTheme(name, { allowFontScaling, highContrast, boldText, reduceMotion }, used),
    [name, allowFontScaling, highContrast, boldText, reduceMotion, used],
  );
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
