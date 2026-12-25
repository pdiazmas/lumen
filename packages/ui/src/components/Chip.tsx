import { Pressable } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Con el texto del sistema al máximo, la píldora crece hasta aquí y no se corta. */
const MAX_SCALE = 1.5;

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
  /** Existe pero ahora no se puede elegir (una talla agotada). */
  disabled?: boolean;
  onPress?: () => void;
}) {
  const { colors, skin } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const fg = selected ? colors.inkInverse : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      aria-pressed={selected}
      onPress={onPress}
      hitSlop={4}
      {...focusProps}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[1],
          minHeight: skin ? 34 : 36,
          paddingHorizontal: space[4],
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: selected ? colors.ink : skin ? colors.surface1 : colors.borderStrong,
          backgroundColor: selected ? colors.ink : skin ? colors.surface1 : 'transparent',
          alignSelf: 'flex-start',
          opacity: disabled ? 0.5 : 1,
        },
        focusStyle,
      ]}
    >
      {/* Elegido: además del relleno, una marca, para distinguirlo aunque estén todos elegidos. */}
      {icon || (selected && !skin) ? (
        <Icon name={icon ?? 'confirmar'} size={16} color={fg} />
      ) : null}
      <Text
        variant="body"
        maxFontSizeMultiplier={MAX_SCALE}
        style={{
          fontFamily: skin ? 'Geist_600SemiBold' : 'Geist_500Medium',
          fontSize: 14,
          lineHeight: 18,
          color: fg,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
