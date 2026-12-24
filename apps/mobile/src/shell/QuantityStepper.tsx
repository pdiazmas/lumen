import { IconButton, Text, radius, space, useTheme } from '@lumen/ui';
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
  const step = (delta: number) => onChange(Math.min(max, Math.max(min, value + delta)));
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
        onPress={value > min ? () => step(-1) : undefined}
      />
      <Text variant="titleSm" accessibilityLabel={t('common.stepper.quantity', { count: value })}>
        {value}
      </Text>
      <IconButton
        icon="anadir"
        label={t('common.stepper.more', { name })}
        onPress={value < max ? () => step(1) : undefined}
      />
    </View>
  );
}
