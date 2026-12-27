import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { useFocusRing } from './focus';
import { RaisedContext } from './surface';
import { Text } from './Text';

export interface CardProps {
  title?: string;
  /** Líneas del título como mucho: en una fila de tarjetas, las hace igual de altas. */
  titleLines?: number;
  description?: string;
  /** Hueco gris para la foto (las fotos reales llegan desde el servidor). */
  media?: boolean;
  onPress?: () => void;
  /**
   * Controles propios bajo el contenido de una tarjeta que se toca entera: van fuera de lo pulsable,
   * porque iOS no entra en los botones de dentro de un botón.
   */
  footer?: ReactNode;
  children?: ReactNode;
}

export function Card({
  title,
  titleLines,
  description,
  media,
  onPress,
  footer,
  children,
}: CardProps) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const body = (
    <>
      {media ? (
        <View style={{ height: 140, borderRadius: radius.md, backgroundColor: colors.surface2 }} />
      ) : null}
      {title ? (
        <Text variant="titleSm" numberOfLines={titleLines}>
          {title}
        </Text>
      ) : null}
      {description ? (
        <Text variant="bodySm" tone="inkMuted">
          {description}
        </Text>
      ) : null}
      {children}
    </>
  );
  const within = (content: ReactNode) => (
    <RaisedContext.Provider value>{content}</RaisedContext.Provider>
  );
  const style = {
    backgroundColor: colors.surface1,
    borderRadius: radius.lg,
    padding: space[4],
    gap: space[2],
  };
  if (!onPress)
    return within(
      <View style={style}>
        {body}
        {footer}
      </View>,
    );
  const pressable = (
    <Pressable
      accessibilityRole="button"
      // Sin título, el lector lee todo el contenido.
      accessibilityLabel={title && [title, description].filter(Boolean).join('. ')}
      onPress={onPress}
      {...focusProps}
      style={[footer ? { gap: space[2] } : style, focusStyle]}
    >
      {body}
    </Pressable>
  );
  if (!footer) return within(pressable);
  return within(
    <View style={style}>
      {pressable}
      {footer}
    </View>,
  );
}
