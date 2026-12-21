import { Text as RNText, type TextProps } from 'react-native';
import { useTheme } from '../theme';
import { textStyle, type ColorToken, type TypeVariant } from '../tokens';

export interface LmTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: ColorToken;
  align?: 'left' | 'center' | 'right';
}

/** Texto con las variantes tipográficas del sistema (Geist, cifras tabulares en importes). */
export function Text({ variant = 'body', tone = 'ink', align, style, ...rest }: LmTextProps) {
  const { colors, allowFontScaling, boldText } = useTheme();
  return (
    <RNText
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={2}
      style={[
        textStyle(variant, boldText),
        { color: colors[tone] },
        align ? { textAlign: align } : null,
        style,
      ]}
      {...rest}
    />
  );
}
