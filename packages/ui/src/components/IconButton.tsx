import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';

/** Botón de icono de 44 px de las cabeceras (patrón lx-ib de las pantallas). Siempre con nombre accesible. */
export function IconButton({
  icon,
  label,
  onPress,
  filled,
  active,
  dot,
  size: glyph,
  color,
  disabled,
}: {
  icon: AnyIconName;
  label: string;
  onPress?: () => void;
  filled?: boolean;
  /** Interruptor encendido (me gusta, guardado): icono relleno y estado para lectores. */
  active?: boolean;
  /** Punto de «hay algo nuevo» (avisos sin ver). El número va en `label` para los lectores. */
  dot?: boolean;
  /** Tamaño del dibujo (24 si no se da). */
  size?: number;
  color?: string;
  /** No se puede usar ahora: se ve apagado y los lectores lo dicen. */
  disabled?: boolean;
}) {
  const { colors, skin } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      {...focusProps}
      style={({ pressed }) => [
        {
          width: size.touch,
          height: size.touch,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: filled ? colors.surface1 : 'transparent',
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
        focusStyle,
      ]}
    >
      <Icon name={icon} solid={active} size={glyph} color={color} />
      {dot ? (
        <View
          testID="icon-button-dot"
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            width: 8,
            height: 8,
            borderRadius: radius.full,
            backgroundColor: skin?.accent ?? colors.ink,
          }}
        />
      ) : null}
    </Pressable>
  );
}
