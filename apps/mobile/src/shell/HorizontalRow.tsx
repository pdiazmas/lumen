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
      // Un poco más alta de lo que ocupa: el margen para tocar de una pastilla no se corta en el borde.
      style={{ marginHorizontal: -margin, marginVertical: -space[1], flexGrow: 0 }}
      contentContainerStyle={{
        paddingHorizontal: margin,
        paddingVertical: space[1],
        gap,
        alignItems: 'flex-start',
      }}
    >
      {children}
    </ScrollView>
  );
}
