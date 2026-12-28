import { Text, space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';

/** Lo mínimo para que un título se lea de corrido. */
const TITLE_MIN = 160;

/** Cabecera de una tarjeta: título, una línea de apoyo y, a la derecha, su estado o su importe. */
export function CardHeading({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
}) {
  return (
    // En un móvil estrecho, lo de la derecha baja de línea antes que dejar el título en columna.
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        gap: space[2],
      }}
    >
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: TITLE_MIN, gap: space[1] }}>
        <Text variant="titleMd" accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone="inkMuted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}
