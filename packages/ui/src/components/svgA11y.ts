import { Platform } from 'react-native';
import type { SvgProps } from 'react-native-svg';

/**
 * Accesibilidad de un dibujo SVG. En la web react-native-svg pasa las props al DOM tal cual, así
 * que allí van los atributos ARIA (`accessible` o `importantForAccessibility` dan avisos y no
 * sirven a los lectores de pantalla); en iOS y Android, las props de React Native.
 */
export function svgA11y(label: string | undefined): SvgProps {
  if (Platform.OS === 'web') {
    return (label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }) as SvgProps;
  }
  return label
    ? { accessible: true, accessibilityRole: 'image', accessibilityLabel: label }
    : {
        accessible: false,
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants',
      };
}
