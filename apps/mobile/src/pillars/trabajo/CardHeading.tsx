import { Badge, Text, space, type BadgeTone } from '@lumen/ui';
import { View } from 'react-native';

/** Cabecera de una tarjeta de Trabajo: título, una línea de apoyo y el estado a la derecha. */
export function CardHeading({
  title,
  subtitle,
  badge,
  tone,
}: {
  title: string;
  subtitle: string;
  badge: string;
  tone: BadgeTone;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[2] }}>
      <View style={{ flex: 1, gap: space[1] }}>
        <Text variant="titleMd">{title}</Text>
        <Text variant="bodySm" tone="inkMuted">
          {subtitle}
        </Text>
      </View>
      <Badge label={badge} tone={tone} />
    </View>
  );
}
