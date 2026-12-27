import { Text, space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';

/** Cabecera de una tarjeta: título, una línea de apoyo y, a la derecha, su estado o su importe. */
export function CardHeading({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle: string;
  trailing?: ReactNode;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[2] }}>
      <View style={{ flex: 1, gap: space[1] }}>
        <Text variant="titleMd" accessibilityRole="header">
          {title}
        </Text>
        <Text variant="bodySm" tone="inkMuted">
          {subtitle}
        </Text>
      </View>
      {trailing}
    </View>
  );
}
