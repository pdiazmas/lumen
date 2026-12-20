import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { useFocusRing } from './focus';
import { Text } from './Text';

export interface CardProps {
  title?: string;
  description?: string;
  /** Hueco gris para la foto (las fotos reales llegan desde el servidor). */
  media?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}

export function Card({ title, description, media, onPress, children }: CardProps) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const body = (
    <>
      {media ? (
        <View style={{ height: 140, borderRadius: radius.md, backgroundColor: colors.surface2 }} />
      ) : null}
      {title ? <Text variant="titleSm">{title}</Text> : null}
      {description ? (
        <Text variant="bodySm" tone="inkMuted">
          {description}
        </Text>
      ) : null}
      {children}
    </>
  );
  const style = {
    backgroundColor: colors.surface1,
    borderRadius: radius.lg,
    padding: space[4],
    gap: space[2],
  };
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      {...focusProps}
      style={[style, focusStyle]}
    >
      {body}
    </Pressable>
  );
}
