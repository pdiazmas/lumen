import { radius, space, useTheme } from '@lumen/ui';
import { View } from 'react-native';

/** Barra de avance hacia un objetivo, de 0 a 1. El texto de al lado dice las cifras. */
export function ProgressBar({ value }: { value: number }) {
  const { colors } = useTheme();
  const percent = Math.round(Math.min(Math.max(value, 0), 1) * 100);
  return (
    <View
      accessibilityRole="progressbar"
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
