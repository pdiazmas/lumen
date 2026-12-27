import { ORDER_MODES, type OrderMode } from '@lumen/contracts';
import { Chip, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** A domicilio o para recoger (COM-10): las dos formas de pedir que hay por ahora. */
export function ModeChips({
  mode,
  onChange,
}: {
  mode: OrderMode;
  onChange: (mode: OrderMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <View
      style={{ flexDirection: 'row', gap: space[2] }}
      accessibilityRole="radiogroup"
      accessibilityLabel={t('comida.modeLabel')}
    >
      {ORDER_MODES.map((item) => (
        <Chip
          key={item}
          label={t(`comida.mode.${item}`)}
          selected={mode === item}
          onPress={() => onChange(item)}
        />
      ))}
    </View>
  );
}
