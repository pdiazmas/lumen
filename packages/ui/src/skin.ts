import { skinExtraIcons, skinIconPaths } from './skinIcons';
import { displayFont, type Colors, type ThemeName } from './tokens';

type Weight = '400' | '500' | '600' | '700';

/**
 * Una piel cambia el aspecto del sistema de diseño dentro de una parte de la app sin tocar sus
 * pantallas: colores, letra, iconos y forma de los controles. Social usa la de Órbita (decisión de
 * producto: Social replica el diseño de Órbita); el resto de LUMEN no lleva piel.
 */
export interface Skin {
  colors: Record<ThemeName, Colors>;
  /** Colores que el sistema monocromo no tiene: acento, mejores amigos y enlaces. */
  extras: Record<ThemeName, SkinExtras>;
  sans: Record<Weight, string>;
  display: string;
  /** Trazo (atributo `d`) que sustituye al icono de LUMEN del mismo nombre. */
  icons: Partial<Record<string, string>>;
  iconStroke: number;
  /** Fondos pastel de los avatares sin foto: cada persona lleva siempre el mismo. */
  avatarTints: string[];
  /** Tinta de las iniciales sobre esos fondos, igual en claro y en oscuro. */
  avatarInk: string;
  /** Controles rectos de esquinas suaves en vez de pastillas. */
  control: { height: number; smallHeight: number; radius: number; smallRadius: number };
}

export interface SkinExtras {
  accent: string;
  close: string;
  link: string;
  primary: string;
}

/** La piel ya resuelta para el tema en uso: lo que lee cada componente. */
export type ActiveSkin = Omit<Skin, 'colors' | 'extras'> & SkinExtras;

interface OrbitaPalette extends SkinExtras {
  bg: string;
  ink: string;
  muted: string;
  line: string;
  surface: string;
  /** Un paso por encima de `surface`: controles apagados y fondos sobre una superficie. */
  raised: string;
  border: string;
  /** Lo que se escribe sobre `danger` y sobre la marca de verificado. */
  onAccent: string;
  /** Fondo del botón principal: con texto blanco encima. */
  button: string;
  danger: string;
  success: string;
  scrim: string;
}

const WHITE = '#FFFFFF';

/**
 * Borde de lo que se marca (casillas, interruptores, casillas de código). Órbita lo lleva más
 * claro; aquí se oscurece lo justo para que se vea (WCAG 1.4.11, 3:1), igual en los dos temas.
 */
const CONTROL_BORDER = '#7A7A86';

const light: OrbitaPalette = {
  bg: '#FFFFFF',
  ink: '#111114',
  muted: '#5E5E6A',
  line: '#EDEDF0',
  surface: '#F1F1F4',
  raised: '#E6E6EB',
  border: CONTROL_BORDER,
  onAccent: WHITE,
  button: '#3D5AFE',
  link: '#2A44D9',
  danger: '#C4122E',
  success: '#006B4B',
  accent: '#FF3D57',
  primary: '#3D5AFE',
  scrim: '#00000073',
  close: '#00A676',
};

const dark: OrbitaPalette = {
  bg: '#0E0E12',
  ink: '#F2F2F5',
  muted: '#A3A3AE',
  line: '#24242B',
  surface: '#1C1C22',
  raised: '#2A2A32',
  border: CONTROL_BORDER,
  onAccent: '#111114',
  button: '#3D5AFE',
  link: '#8FA3FF',
  danger: '#FF6B7D',
  success: '#3DD598',
  accent: '#FF3D57',
  primary: '#5C76FF',
  scrim: '#00000099',
  close: '#00C389',
};

/** La paleta de Órbita repartida en los nombres de color de LUMEN. */
function toColors(p: OrbitaPalette): Colors {
  return {
    surface0: p.bg,
    surface1: p.surface,
    surface2: p.raised,
    border: p.line,
    borderStrong: p.border,
    ink: p.ink,
    inkMuted: p.muted,
    inkSubtle: p.muted,
    inkInverse: p.bg,
    brand: p.button,
    brandInk: WHITE,
    brandText: p.link,
    brandSoft: p.surface,
    onAccent: p.onAccent,
    success: p.success,
    successSoft: p.surface,
    warning: p.ink,
    warningSoft: p.surface,
    danger: p.danger,
    dangerSoft: p.surface,
    info: p.link,
    infoSoft: p.surface,
    verified: p.primary,
    focus: p.ink,
    scrim: p.scrim,
  };
}

const extras = ({ accent, close, link, primary }: OrbitaPalette): SkinExtras => ({
  accent,
  close,
  link,
  primary,
});

export const orbitaSkin: Skin = {
  colors: { light: toColors(light), dark: toColors(dark) },
  extras: { light: extras(light), dark: extras(dark) },
  sans: {
    '400': 'Inter_400Regular',
    '500': 'Inter_500Medium',
    '600': 'Inter_600SemiBold',
    '700': 'Inter_700Bold',
  },
  display: displayFont,
  icons: skinIconPaths,
  iconStroke: 1.8,
  avatarInk: light.ink,
  avatarTints: ['#FFD6DD', '#D6E4FF', '#D9F5E5', '#FFE8C7', '#E8DBFF', '#CFF1F5'],
  control: { height: 48, smallHeight: 34, radius: 12, smallRadius: 9 },
};

export type SkinIconName = keyof typeof skinExtraIcons;

/** Sin piel, un icono propio de Órbita se pinta con el de LUMEN que más se le parece. */
export const skinIconFallback = {
  plusSquare: 'anadir',
  grid: 'galeria',
  tag: 'perfil',
  menu: 'mas',
  users: 'perfil',
  userPlus: 'anadir',
  music: 'reproducir',
  volume: 'silencio',
  smile: 'me-gusta',
  live: 'video',
  text: 'editar',
  clock: 'calendario',
  block: 'ocultar',
  help: 'alerta',
  refresh: 'girar',
  video: 'video',
} as const satisfies Record<SkinIconName, string>;

export { skinExtraIcons };
