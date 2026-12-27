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
  /** Alto contraste (TRV-10): los campos enseñan su borde también donde el diseño no lo lleva. */
  highContrast: boolean;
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
  light: {
    success: '#004D33',
    danger: '#7A1009',
    warning: '#5A3500',
    info: '#0E3A8A',
    brandText: '#5A3500',
  },
  dark: { danger: '#FFA59C' },
};

/** La piel de Social es azul: sus enlaces y su botón también llegan a 7:1. */
const STRONG_SKIN_LINK: Record<ThemeName, string> = { light: '#1B2FA8', dark: '#B3C0FF' };
const STRONG_SKIN_BUTTON = '#2A44D9';

/**
 * Alto contraste: los textos secundarios pasan a ser como el principal y los bordes, fuertes. Así
 * todo el texto supera 7:1 (WCAG AAA) sin cambiar el monocromo de LUMEN.
 */
function strongColors(base: Colors, name: ThemeName, skinned: boolean): Colors {
  const link = STRONG_SKIN_LINK[name];
  return {
    ...base,
    ...STRONG_STATUS[name],
    ...(skinned ? { brandText: link, info: link, brand: STRONG_SKIN_BUTTON } : null),
    inkMuted: base.ink,
    inkSubtle: base.ink,
    border: base.borderStrong,
    borderStrong: base.ink,
  };
}

export function makeTheme(name: ThemeName, options: AccessibilityOptions = {}, skin?: Skin): Theme {
  const {
    allowFontScaling = true,
    highContrast = false,
    boldText = false,
    reduceMotion = false,
  } = options;
  const active = skin && activeSkin(skin, name);
  const base = (skin?.colors ?? colors)[name];
  return {
    name,
    colors: highContrast ? strongColors(base, name, !!skin) : base,
    shadowSheet: shadowSheet[name],
    allowFontScaling,
    highContrast,
    boldText,
    reduceMotion,
    skin: active && highContrast ? { ...active, link: STRONG_SKIN_LINK[name] } : active,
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
