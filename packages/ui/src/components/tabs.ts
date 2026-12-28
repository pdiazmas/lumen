import { Platform, type PressableProps } from 'react-native';
import { useUiLabels } from '../labels';

/**
 * Lo que oye el lector de pantalla en cada pestaña de una fila: su nombre, si es la abierta y que es
 * una pestaña. El iPhone no conoce ese papel y diría solo el nombre, así que ahí se le da escrito.
 */
export function useTabProps(count: number) {
  const { tab } = useUiLabels();
  return (label: string, selected: boolean, index: number): PressableProps => ({
    accessibilityRole: 'tab',
    accessibilityLabel: label,
    accessibilityState: { selected },
    'aria-selected': selected,
    accessibilityValue: Platform.OS === 'ios' ? { text: tab(index + 1, count) } : undefined,
    // Con letra grande, mantener pulsado la enseña en grande (iOS): la fila no crece.
    accessibilityShowsLargeContentViewer: true,
    accessibilityLargeContentTitle: label,
  });
}
