import { radius, space, useTheme } from '@lumen/ui';
import { View } from 'react-native';

/** Barra de avance hacia un objetivo, de 0 a 1; `label` dice de qué. El texto de al lado dice las cifras. */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const { colors } = useTheme();
  const percent = Math.round(Math.min(Math.max(value, 0), 1) * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: space[2], borderRadius: radius.sm, backgroundColor: colors.surface2 }}
    >
      <View
        style={{
          width: `${percent}%`,
          height: '100%',
          borderRadius: radius.sm,
          backgroundColor: colors.ink,
        }}
      />
    </View>
  );
}
