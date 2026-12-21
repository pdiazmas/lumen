import { radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Indicador de pasos (lx-steps): una barra por paso, encendidas hasta el actual. */
export function StepDots({ current, total }: { current: number; total: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('kyc.step', { current, total })}
      style={{ flexDirection: 'row', gap: space[1] }}
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 4,
            borderRadius: radius.full,
            backgroundColor: i < current ? colors.ink : colors.surface2,
          }}
        />
      ))}
    </View>
  );
}
