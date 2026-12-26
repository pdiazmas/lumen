import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';
import { useIconFill } from './surface';

const LARGE = 64;
/** El dibujo sobre cada relleno. */
const ON_TONE = { brand: 'brandInk', danger: 'onAccent', ink: 'surface0' } as const;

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
  tone,
  large,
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
  /**
   * Relleno de color: la acción principal de la pantalla (contestar), la que corta (colgar) o, en
   * `ink`, algo que está encendido (la cámara en una llamada).
   */
  tone?: 'brand' | 'danger' | 'ink';
  /** 64 px, para acertar sin mirar: los botones de una llamada. */
  large?: boolean;
  /** No se puede usar ahora: se ve apagado y los lectores lo dicen. */
  disabled?: boolean;
}) {
  const { colors, skin } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const iconFill = useIconFill();
  const diameter = large ? LARGE : size.touch;
  const fill = tone
    ? { bg: colors[tone], fg: colors[ON_TONE[tone]] }
    : { bg: filled ? iconFill : 'transparent', fg: color };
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
          width: diameter,
          height: diameter,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: fill.bg,
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
        focusStyle,
      ]}
    >
      <Icon name={icon} solid={active} size={glyph} color={fill.fg} />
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
