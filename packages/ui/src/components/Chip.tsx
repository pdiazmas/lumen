import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Con el texto del sistema al máximo, la píldora crece hasta aquí y no se corta. */
const MAX_SCALE = 1.5;

/** Píldora: con `onPress` es un botón que se elige; sin él, un dato que solo se lee. */
export function Chip({
  label,
  selected = false,
  icon,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  /** Lo que lee el lector de pantalla cuando el texto solo no basta («2» → «2 personas»). */
  accessibilityLabel?: string;
  selected?: boolean;
  icon?: IconName;
  /** Ahora no se puede elegir: una talla agotada o mientras se guarda otra. Se ve apagada. */
  disabled?: boolean;
  onPress?: () => void;
}) {
  const { colors, highContrast, skin } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const height = skin ? 34 : 36;
  const fg = selected ? colors.inkInverse : colors.ink;
  const box = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space[1],
    minHeight: height,
    paddingHorizontal: space[4],
    paddingVertical: space[1],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: selected
      ? colors.ink
      : skin && !highContrast
        ? colors.surface1
        : colors.borderStrong,
    backgroundColor: selected ? colors.ink : skin ? colors.surface1 : 'transparent',
    alignSelf: 'flex-start' as const,
    // Un texto más ancho que la pantalla pasa a la línea siguiente en vez de salirse.
    maxWidth: '100%' as const,
  };
  const content = (
    <>
      {/* Elegido: además del relleno, una marca, para distinguirlo aunque estén todos elegidos. */}
      {icon || (selected && !skin) ? (
        <Icon name={icon ?? 'confirmar'} size={16} color={fg} />
      ) : null}
      <Text
        variant="body"
        maxFontSizeMultiplier={MAX_SCALE}
        style={{
          flexShrink: 1,
          fontFamily: skin ? 'Geist_600SemiBold' : 'Geist_500Medium',
          fontSize: 14,
          lineHeight: 18,
          color: fg,
        }}
      >
        {label}
      </Text>
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel ?? label} style={box}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      aria-pressed={selected}
      onPress={onPress}
      hitSlop={(size.touch - height) / 2}
      {...focusProps}
      style={[box, disabled ? { opacity: 0.5 } : null, focusStyle]}
    >
      {content}
    </Pressable>
  );
}
