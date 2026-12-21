import { IconButton, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { clampQuantity } from './cartStore';

/** Cantidad de un plato con menos y más (m-com-plato). Lo que se anuncia es el nombre del plato. */
export function Stepper({
  name,
  value,
  min = 0,
  onChange,
}: {
  name: string;
  value: number;
  min?: number;
  onChange: (value: number) => void;
}) {
  const { t } = useTranslation();
  const step = (delta: number) => onChange(Math.max(min, clampQuantity(value + delta)));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <IconButton
        icon="menos"
        label={t('comida.less', { name })}
        onPress={value > min ? () => step(-1) : undefined}
      />
      <Text variant="titleSm" accessibilityLabel={t('comida.quantity', { count: value })}>
        {value}
      </Text>
      <IconButton icon="mas" label={t('comida.more', { name })} onPress={() => step(1)} />
    </View>
  );
}
