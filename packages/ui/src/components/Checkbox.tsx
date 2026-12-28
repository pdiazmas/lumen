import { Platform, Pressable, View } from 'react-native';
import { useUiLabels } from '../labels';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { useFocusRing } from './focus';
import { Icon } from './Icon';
import { Text } from './Text';

export interface CheckboxProps {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

/** Casilla con texto (aceptar términos, confirmar edad). Toda la fila es la zona táctil. */
export function Checkbox({ label, value, onChange }: CheckboxProps) {
  const { colors } = useTheme();
  const labels = useUiLabels();
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <Pressable
      // Como botón con el estado en texto: con el papel de casilla iOS lo dice además en inglés.
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: value ? labels.checked : labels.unchecked }}
      // La web no lee ese texto: allí sí es una casilla con su estado.
      {...(Platform.OS === 'web' ? { role: 'checkbox' as const, 'aria-checked': value } : null)}
      onPress={() => onChange(!value)}
      {...focusProps}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: space[3],
          minHeight: size.touch,
          paddingVertical: space[2],
        },
        focusStyle,
      ]}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: radius.sm,
          borderWidth: 1.5,
          borderColor: value ? colors.ink : colors.borderStrong,
          backgroundColor: value ? colors.ink : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {value ? <Icon name="confirmar" size={16} color={colors.inkInverse} /> : null}
      </View>
      <Text variant="bodySm" style={{ flex: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}
