import { announce, IconButton, Text, radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Cantidad con menos y más (m-com-plato). Lo que se anuncia es el nombre de lo que se cuenta. */
export function QuantityStepper({
  name,
  value,
  min = 0,
  max,
  onChange,
}: {
  name: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const step = (delta: number) => {
    const next = Math.min(max, Math.max(min, value + delta));
    onChange(next);
    // El foco se queda en el botón: sin decirlo, no se sabe cuántos van.
    announce(t('common.stepper.quantity', { count: next }));
  };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[1],
        borderRadius: radius.full,
        // Un tono por encima de la hoja y de la tarjeta, para que la cápsula se vea en las dos.
        backgroundColor: colors.surface2,
      }}
    >
      <IconButton
        icon="menos"
        label={t('common.stepper.less', { name })}
        disabled={value <= min}
        onPress={() => step(-1)}
      />
      <Text variant="titleSm" accessibilityLabel={t('common.stepper.quantity', { count: value })}>
        {value}
      </Text>
      <IconButton
        icon="anadir"
        label={t('common.stepper.more', { name })}
        disabled={value >= max}
        onPress={() => step(1)}
      />
    </View>
  );
}
