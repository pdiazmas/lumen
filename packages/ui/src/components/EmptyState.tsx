import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: IconName;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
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
          width: 88,
          height: 88,
          borderRadius: radius.full,
          backgroundColor: colors.surface1,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={36} strokeWidth={1.75} />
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
