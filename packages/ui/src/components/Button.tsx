import { ActivityIndicator, Pressable, View, type PressableProps } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space, type ColorToken } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';
import { useControlFill } from './surface';
import { Text } from './Text';

export type ButtonVariant = 'primary' | 'solid' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  /** primary es ámbar: uno solo por pantalla. */
  variant?: ButtonVariant;
  icon?: AnyIconName;
  small?: boolean;
  /** Color del texto de un botón sin relleno, cuando va sobre una superficie que no es la de la pantalla (una burbuja). */
  tone?: ColorToken;
  block?: boolean;
  /** Centrado bajo un contenido centrado (avatar, estado vacío); por defecto, a la izquierda. */
  centered?: boolean;
  loading?: boolean;
  /** Un desplegable: si lo que abre está a la vista. */
  expanded?: boolean;
  /** Enlace solo en su línea: su texto, no su zona de toque, empieza donde el resto. */
  flush?: boolean;
}

/** Cuánto encoge un control mientras se pulsa. */
export const PRESSED_SCALE = 0.97;

/** Botón en pastilla. Altura de control 52 px (36 px en pequeño, con zona táctil de 44 px). */
export function Button({
  label,
  variant = 'primary',
  icon,
  small,
  tone,
  block,
  centered,
  loading,
  expanded,
  flush,
  disabled,
  ...rest
}: ButtonProps) {
  const { colors, skin, highContrast } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const fill = useControlFill();
  // Sin acción (p. ej. formulario incompleto) también se ve apagado, no solo con `disabled`.
  const off = disabled || loading || !rest.onPress;
  const palette = {
    primary: { bg: colors.brand, fg: colors.brandInk, border: 'transparent' },
    solid: { bg: colors.ink, fg: colors.inkInverse, border: 'transparent' },
    secondary: skin
      ? { bg: fill, fg: colors.ink, border: 'transparent' }
      : { bg: 'transparent', fg: colors.ink, border: colors.borderStrong },
    ghost: { bg: 'transparent', fg: skin?.link ?? colors.ink, border: 'transparent' },
    danger: { bg: colors.danger, fg: colors.inkInverse, border: 'transparent' },
  }[variant];
  // Un enlace apagado con la piel no lleva caja: solo baja de tono.
  const bg = off && !(skin && variant === 'ghost') ? colors.surface2 : palette.bg;
  const hollow = variant === 'ghost' || variant === 'secondary';
  const fg = off ? colors.inkSubtle : hollow && tone ? colors[tone] : palette.fg;
  const control = skin?.control;
  const height = small ? (control?.smallHeight ?? 36) : (control?.height ?? size.control);
  const corner = control ? (small ? control.smallRadius : control.radius) : radius.full;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading, expanded }}
      disabled={off}
      hitSlop={small ? (size.touch - height) / 2 : undefined}
      {...focusProps}
      {...rest}
      style={({ pressed }) => [
        {
          minHeight: height,
          // Un botón pequeño que llena su hueco (tres en fila) no necesita margen: cortaba palabras.
          paddingHorizontal:
            variant === 'ghost' || (small && block) ? space[2] : small ? space[4] : space[6],
          marginLeft: flush ? -space[2] - 1 : undefined,
          borderRadius: corner,
          borderWidth: 1,
          // En alto contraste el texto apagado no baja de tono: lo dice el borde.
          borderStyle: off && highContrast ? 'dashed' : 'solid',
          borderColor: off ? (highContrast ? colors.borderStrong : 'transparent') : palette.border,
          backgroundColor: bg,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[2],
          opacity: pressed ? 0.8 : 1,
          // Se hunde un poco al tocarlo: responde al dedo antes de que pase nada más.
          transform: [{ scale: pressed ? PRESSED_SCALE : 1 }],
          alignSelf: block ? 'stretch' : centered ? 'center' : 'flex-start',
        },
        focusStyle,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : icon ? (
        <View style={{ flexShrink: 0 }}>
          <Icon name={icon} size={16} color={fg} />
        </View>
      ) : null}
      {/* Un nombre largo ocupa dos líneas dentro de la píldora: no se sale por los lados. */}
      <View style={{ flexShrink: 1 }}>
        <Text
          variant="label"
          align="center"
          // Con la letra del sistema al máximo un botón no dobla su tamaño: taparía lo que tiene
          // encima. El pequeño vive en sitios estrechos (cabeceras de sección) y crece aún menos.
          maxFontSizeMultiplier={small ? 1.3 : 1.4}
          style={[
            { color: fg },
            small ? { fontSize: 13 } : null,
            variant === 'ghost' && !skin ? { textDecorationLine: 'underline' } : null,
          ]}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
