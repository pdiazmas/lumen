import { Text, space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';

/** Título de un grupo dentro de una pantalla: el mismo en toda la app. */
export function SectionTitle({ children }: { children: string }) {
  return (
    <Text variant="label" tone="inkMuted" accessibilityRole="header">
      {children}
    </Text>
  );
}

/** Grupo de filas con título (lm-list-title). radiogroup cuando las filas son opciones excluyentes. */
export function ListSection({
  title,
  radiogroup,
  action,
  children,
}: {
  title: string;
  radiogroup?: boolean;
  /** Enlace de la sección («Ver todos»), a la derecha del título. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View accessibilityRole={radiogroup ? 'radiogroup' : undefined} accessibilityLabel={title}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: space[6],
          marginBottom: space[2],
        }}
      >
        <View style={{ flex: 1 }}>
          <SectionTitle>{title}</SectionTitle>
        </View>
        {/* El enlace acaba en el margen: su texto, no su zona de toque. */}
        {action ? <View style={{ marginRight: -space[2] }}>{action}</View> : null}
      </View>
      {children}
    </View>
  );
}
