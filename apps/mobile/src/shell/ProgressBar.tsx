import { radius, useTheme, type ColorToken } from '@lumen/ui';
import { View } from 'react-native';

/** Barra de progreso fina, como la del diseño (lx-bar). */
export function ProgressBar({ value, tone }: { value: number; tone: ColorToken }) {
  const { colors } = useTheme();
  return (
    <View style={{ height: 3, borderRadius: radius.full, overflow: 'hidden' }}>
      {/* La pista es del mismo tono, más floja: se distingue también dentro de una burbuja. */}
      <View
        style={{
          position: 'absolute',
          width: '100%',
          height: 3,
          backgroundColor: colors[tone],
          opacity: 0.25,
        }}
      />
      <View
        style={{
          width: `${Math.min(100, Math.max(0, value * 100))}%`,
          height: 3,
          borderRadius: radius.full,
          backgroundColor: colors[tone],
        }}
      />
    </View>
  );
}
