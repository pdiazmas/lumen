import { Text } from '@lumen/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';

/** Grupo de filas con título (lm-list-title). radiogroup cuando las filas son opciones excluyentes. */
export function ListSection({
  title,
  radiogroup,
  children,
}: {
  title: string;
  radiogroup?: boolean;
  children: ReactNode;
}) {
  return (
    <View accessibilityRole={radiogroup ? 'radiogroup' : undefined} accessibilityLabel={title}>
      <Text variant="label" tone="inkMuted" accessibilityRole="header" style={{ marginBottom: 8 }}>
        {title}
      </Text>
      {children}
    </View>
  );
}
