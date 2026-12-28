import { tokenData } from './tokens.generated';

export type ThemeName = 'dark' | 'light';
export type ColorToken = keyof (typeof tokenData.colors)['dark'];
export type Colors = Record<ColorToken, string>;
export type TypeVariant = keyof typeof tokenData.typography;

export const colors: Record<ThemeName, Colors> = tokenData.colors;
export const typography = tokenData.typography;
export const space = tokenData.space;
export const radius = tokenData.radius;
export const size = tokenData.size;
/** Ancho de la columna de contenido en ordenador, y de las hojas que se abren sobre ella. */
export const columnWidth = 640;
export const shadowSheet = tokenData.shadowSheet;

/** Nombres de las fuentes tal y como se registran con expo-font. */
export const fontFiles = {
  sans: {
    '400': 'Geist_400Regular',
    '500': 'Geist_500Medium',
    '600': 'Geist_600SemiBold',
    '700': 'Geist_700Bold',
  },
  mono: { '500': 'GeistMono_500Medium' },
} as const;

export function fontFamily(family: 'sans' | 'mono', weight: string): string {
  if (family === 'mono') return fontFiles.mono['500'];
  const w = (weight in fontFiles.sans ? weight : '400') as keyof typeof fontFiles.sans;
  return fontFiles.sans[w];
}

/** Letra de titulares: la marca de cada apartado («social.», «banco.») y los títulos de página. */
export const displayFont = 'SpaceGrotesk_700Bold';

/** Texto sobre fotos y vídeos: claro y con sombra en cualquier tema, para que se lea sobre la imagen. */
export const onMedia = {
  color: colors.dark.ink,
  textShadowColor: colors.dark.scrim,
  textShadowRadius: 4,
} as const;

/** Con «Texto en negrita» (accesibilidad), cada peso sube un escalón. */
const BOLDER = { '400': '600', '500': '600', '600': '700', '700': '700' } as const;

export type FontWeight = keyof typeof fontFiles.sans;

/** El peso que toca según «Texto en negrita». */
export const weightFor = (weight: FontWeight, bold: boolean): FontWeight =>
  bold ? BOLDER[weight] : weight;

/** Estilo de texto de React Native para una variante tipográfica del sistema. */
export function textStyle(
  variant: TypeVariant,
  bold = false,
  sans?: Record<keyof typeof fontFiles.sans, string>,
) {
  const t = typography[variant] as {
    family: 'sans' | 'mono';
    fontSize: number;
    lineHeight: number;
    fontWeight: FontWeight;
    letterSpacingEm?: number;
    tabular?: boolean;
  };
  const weight = weightFor(t.fontWeight, bold);
  return {
    fontFamily: sans && t.family === 'sans' ? sans[weight] : fontFamily(t.family, weight),
    fontSize: t.fontSize,
    lineHeight: t.lineHeight,
    ...(t.letterSpacingEm ? { letterSpacing: t.letterSpacingEm * t.fontSize } : {}),
    ...(t.tabular ? { fontVariant: ['tabular-nums' as const] } : {}),
  };
}
