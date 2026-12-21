import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size, space } from '../tokens';
import { useFocusRing } from './focus';
import { Text } from './Text';

export interface SwitchProps {
  label: string;
  description?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}

/** Interruptor en fila: toda la fila es la zona táctil. */
export function Switch({ label, description, value, onChange, disabled, last }: SwitchProps) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      aria-checked={value}
      disabled={disabled}
      onPress={() => onChange(!value)}
      {...focusProps}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: space[4],
          minHeight: size.touch,
          paddingVertical: space[3],
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: colors.border,
          opacity: disabled ? 0.5 : 1,
        },
        focusStyle,
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text>{label}</Text>
        {description ? (
          <Text variant="bodySm" tone="inkMuted">
            {description}
          </Text>
        ) : null}
      </View>
      <View
        style={{
          width: 52,
          height: 32,
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: value ? colors.ink : colors.borderStrong,
          backgroundColor: value ? colors.ink : colors.surface2,
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: radius.full,
            marginLeft: value ? 23 : 3,
            backgroundColor: value ? colors.inkInverse : colors.inkMuted,
          }}
        />
      </View>
    </Pressable>
  );
}
