import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Icon, type AnyIconName } from './Icon';
import { Text } from './Text';

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: AnyIconName;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  const { colors, skin } = useTheme();
  return (
    <View
      style={{
        alignItems: 'center',
        gap: space[3],
        paddingVertical: space[8],
        paddingHorizontal: space[6],
      }}
    >
      <View
        style={{
          width: skin ? 72 : 88,
          height: skin ? 72 : 88,
          borderRadius: radius.full,
          // Órbita: círculo con borde en vez de relleno.
          backgroundColor: skin ? 'transparent' : colors.surface1,
          borderWidth: skin ? 2 : 0,
          borderColor: colors.ink,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={skin ? 34 : 36} strokeWidth={skin ? undefined : 1.75} />
      </View>
      <Text variant="titleMd" align="center" accessibilityRole="header">
        {title}
      </Text>
      {text ? (
        <Text tone="inkMuted" align="center">
          {text}
        </Text>
      ) : null}
      {action ? <View style={{ alignSelf: 'center' }}>{action}</View> : null}
    </View>
  );
}
