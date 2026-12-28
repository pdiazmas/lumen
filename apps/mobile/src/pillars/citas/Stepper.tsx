import { IconButton, Text, space } from '@lumen/ui';
import { useEffect, useRef } from 'react';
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

/** Cada cuánto da otro paso mientras se mantiene pulsado. */
const REPEAT_MS = 80;

/**
 * Número con botones de menos y más, dentro de un rango (edad y distancia, m-cit-preferencias).
 * Manteniendo pulsado sigue solo: de 160 a 25 km son 27 toques.
 */
export function Stepper({ label, value, min, max, step = 1, format, onChange }: StepperProps) {
  const { t } = useTranslation();
  const move = (by: number) => {
    const next = Math.min(max, Math.max(min, value + by));
    if (next !== value) onChange(next);
  };
  // El temporizador da el paso desde el número de ahora, no desde el de cuando se empezó a pulsar.
  const latest = useRef(move);
  useEffect(() => {
    latest.current = move;
  });
  const repeating = useRef<ReturnType<typeof setInterval>>(undefined);
  const release = () => clearInterval(repeating.current);
  useEffect(() => release, []);
  const hold = (by: number) => {
    release();
    repeating.current = setInterval(() => latest.current(by), REPEAT_MS);
  };
  const shown = format ? format(value) : String(value);
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: shown }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) =>
        move(nativeEvent.actionName === 'increment' ? step : -step)
      }
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 56 }}
    >
      <Text style={{ flex: 1 }}>{label}</Text>
      <IconButton
        icon="menos"
        label={t('citas.less', { label })}
        disabled={value <= min}
        onPress={() => move(-step)}
        onLongPress={() => hold(-step)}
        onPressOut={release}
      />
      <Text variant="bodySm" style={{ minWidth: 56, textAlign: 'center' }}>
        {shown}
      </Text>
      <IconButton
        icon="anadir"
        label={t('citas.more', { label })}
        disabled={value >= max}
        onPress={() => move(step)}
        onLongPress={() => hold(step)}
        onPressOut={release}
      />
    </View>
  );
}
