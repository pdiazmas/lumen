import { space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { ScrollView, View, type AccessibilityRole } from 'react-native';
import { useScreenMargin } from './Screen';
import { useIsDesktop } from './useLayout';

/**
 * Fila que se desplaza de lado (filtros, historias): empieza en la línea del contenido y sale por
 * los dos bordes de la pantalla, en vez de cortarse en el margen. En ordenador, donde la rueda del
 * ratón no la movería, ocupa las líneas que haga falta.
 */
export function HorizontalRow({
  children,
  gap = space[2],
  role,
  label,
}: {
  children: ReactNode;
  gap?: number;
  role?: AccessibilityRole;
  /** Nombre del grupo para el lector de pantalla. */
  label?: string;
}) {
  const margin = useScreenMargin();
  if (useIsDesktop())
    return (
      <View
        accessibilityRole={role}
        accessibilityLabel={label}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}
      >
        {children}
      </View>
    );
  return (
    <ScrollView
      horizontal
      accessibilityRole={role}
      accessibilityLabel={label}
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
