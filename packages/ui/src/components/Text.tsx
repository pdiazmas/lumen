import { useEffect } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  Text as RNText,
  type TextProps,
} from 'react-native';
import { useTheme } from '../theme';
import { fontFiles, textStyle, type ColorToken, type TypeVariant } from '../tokens';

export interface LmTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: ColorToken;
  align?: 'left' | 'center' | 'right';
}

/** Texto con las variantes tipográficas del sistema (Geist, cifras tabulares en importes). */
export function Text({ variant = 'body', tone = 'ink', align, style, ...rest }: LmTextProps) {
  const { colors, allowFontScaling, boldText, skin } = useTheme();
  useLiveRegion(rest.accessibilityLiveRegion, rest.children);
  const base = textStyle(variant, boldText, skin?.sans);
  return (
    <RNText
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={2}
      style={[
        base,
        { color: colors[tone] },
        align ? { textAlign: align } : null,
        style,
        skinFont(style, skin?.sans),
        roomForGlyphs(base.lineHeight, style),
      ]}
      {...rest}
    />
  );
}

/** `accessibilityLiveRegion` solo existe en Android: en iOS se le dice el texto a VoiceOver. */
function useLiveRegion(region: TextProps['accessibilityLiveRegion'], children: unknown) {
  const spoken =
    Platform.OS === 'ios' && region && region !== 'none' && typeof children === 'string'
      ? children
      : null;
  useEffect(() => {
    if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);
}

/**
 * Un tamaño de letra mayor que el interlineado de la variante corta las letras por arriba (las
 * casillas del código, las iniciales del avatar). Si el estilo sube el tamaño sin dar interlineado,
 * o con uno más bajo que la letra, se da uno proporcionado.
 */
function roomForGlyphs(variantLineHeight: number, style: TextProps['style']) {
  const { fontSize, lineHeight } = StyleSheet.flatten(style) ?? {};
  if (fontSize === undefined) return null;
  const tight =
    lineHeight === undefined ? fontSize > variantLineHeight * 0.8 : lineHeight < fontSize * 1.15;
  return tight ? { lineHeight: Math.ceil(fontSize * 1.25) } : null;
}

type Sans = Record<keyof typeof fontFiles.sans, string>;
const WEIGHT_OF = Object.fromEntries(
  Object.entries(fontFiles.sans).map(([weight, file]) => [file, weight]),
) as Record<string, keyof Sans>;

/** Con piel, una letra de LUMEN puesta a mano en el estilo pasa a la de la piel, con su mismo peso. */
export function skinFont(style: TextProps['style'], sans?: Sans) {
  const weight = sans && WEIGHT_OF[StyleSheet.flatten(style)?.fontFamily ?? ''];
  return weight ? { fontFamily: sans[weight] } : null;
}
