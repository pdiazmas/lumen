import { IconButton, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}

/** Número con botones de menos y más, dentro de un rango (edad y distancia, m-cit-preferencias). */
export function Stepper({ label, value, min, max, step = 1, format, onChange }: StepperProps) {
  const { t } = useTranslation();
  const shown = format ? format(value) : String(value);
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: shown }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) =>
        onChange(
          Math.min(
            max,
            Math.max(min, value + (nativeEvent.actionName === 'increment' ? step : -step)),
          ),
        )
      }
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 56 }}
    >
      <Text style={{ flex: 1 }}>{label}</Text>
      <IconButton
        icon="menos"
        label={t('citas.less', { label })}
        onPress={value > min ? () => onChange(Math.max(min, value - step)) : undefined}
      />
      <Text variant="bodySm" tone="inkMuted" style={{ minWidth: 56, textAlign: 'center' }}>
        {shown}
      </Text>
      <IconButton
        icon="anadir"
        label={t('citas.more', { label })}
        onPress={value < max ? () => onChange(Math.min(max, value + step)) : undefined}
      />
    </View>
  );
}
