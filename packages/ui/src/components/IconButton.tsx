import { Pressable } from 'react-native';
import { useTheme } from '../theme';
import { radius, size } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type IconName } from './Icon';

/** Botón de icono de 44 px de las cabeceras (patrón lx-ib de las pantallas). Siempre con nombre accesible. */
export function IconButton({
  icon,
  label,
  onPress,
  filled,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  filled?: boolean;
}) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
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
          opacity: pressed ? 0.7 : 1,
        },
        focusStyle,
      ]}
    >
      <Icon name={icon} />
    </Pressable>
  );
}
