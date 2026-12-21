import { Icon, Text, radius, space, useTheme, type IconName } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

/**
 * Marco de una tarjeta de Inicio (m-trv-inicio, TRV-02): de qué pilar es, lo más importante de él
 * y a dónde lleva. Grande, para que se lea antes que las publicaciones.
 */
export function SummaryCard({
  icon,
  label,
  href,
  accessibilityLabel,
  children,
}: {
  icon: IconName;
  /** Nombre del pilar, en la cabecera de la tarjeta. */
  label: string;
  href: Href;
  accessibilityLabel: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => router.push(href)}
      style={({ pressed }) => ({
        gap: space[4],
        padding: space[5],
        borderRadius: radius.xl,
        backgroundColor: pressed ? colors.surface2 : colors.surface1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name={icon} size={16} tone="inkMuted" />
        <Text variant="caption" tone="inkMuted" style={{ flex: 1, textTransform: 'uppercase' }}>
          {label}
        </Text>
        <Icon name="siguiente" size={16} tone="inkSubtle" />
      </View>
      {children}
    </Pressable>
  );
}
