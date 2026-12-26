import { Text as RNText, StyleSheet, type TextProps } from 'react-native';
import { useTheme } from '../theme';
import {
  fontFiles,
  textStyle,
  weightFor,
  type ColorToken,
  type FontWeight,
  type TypeVariant,
} from '../tokens';

export interface LmTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: ColorToken;
  align?: 'left' | 'center' | 'right';
}

/** Texto con las variantes tipográficas del sistema (Geist, cifras tabulares en importes). */
export function Text({ variant = 'body', tone = 'ink', align, style, ...rest }: LmTextProps) {
  const { colors, allowFontScaling, boldText, skin } = useTheme();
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
        handWrittenFont(style, boldText, skin?.sans),
        roomForGlyphs(base.lineHeight, style),
      ]}
      {...rest}
    />
  );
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

const WEIGHT_OF = Object.fromEntries(
  Object.entries(fontFiles.sans).map(([weight, file]) => [file, weight]),
) as Record<string, FontWeight | undefined>;

/**
 * Una letra de LUMEN puesta a mano en el estilo sigue las mismas reglas que las variantes: con piel
 * pasa a la de la piel y con «Texto en negrita» sube de peso.
 */
function handWrittenFont(
  style: TextProps['style'],
  bold: boolean,
  sans: Record<FontWeight, string> = fontFiles.sans,
) {
  const weight = WEIGHT_OF[StyleSheet.flatten(style)?.fontFamily ?? ''];
  return weight ? { fontFamily: sans[weightFor(weight, bold)] } : null;
}
