import { Text, displayFont, useTheme } from '@lumen/ui';
import type { StyleProp, TextStyle } from 'react-native';

/**
 * Título de un apartado con el estilo de marca: en minúscula, con la letra de titulares y un punto
 * de color al final («social.», «tarjetas.»). El lector de pantalla oye el título tal cual.
 */
export function Wordmark({ title, style }: { title: string; style?: StyleProp<TextStyle> }) {
  const { colors, skin } = useTheme();
  const size = { fontFamily: displayFont, fontSize: 28, lineHeight: 34 };
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel={title}
      numberOfLines={1}
      maxFontSizeMultiplier={1.2}
      style={[size, { letterSpacing: -0.8 }, style]}
    >
      {title.toLowerCase()}
      <Text style={[size, { color: skin?.accent ?? colors.brand }]}>.</Text>
    </Text>
  );
}
