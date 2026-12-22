import { space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { ScrollView, type AccessibilityRole } from 'react-native';
import { useScreenMargin } from './Screen';

/**
 * Fila que se desplaza de lado (filtros, historias): empieza en la línea del contenido y sale por
 * los dos bordes de la pantalla, en vez de cortarse en el margen.
 */
export function HorizontalRow({
  children,
  gap = space[2],
  role,
}: {
  children: ReactNode;
  gap?: number;
  role?: AccessibilityRole;
}) {
  const margin = useScreenMargin();
  return (
    <ScrollView
      horizontal
      accessibilityRole={role}
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -margin, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: margin, gap, alignItems: 'flex-start' }}
    >
      {children}
    </ScrollView>
  );
}
