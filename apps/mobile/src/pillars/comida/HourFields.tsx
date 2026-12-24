import { TextField, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { maskTime } from '@/shell/masks';

/** Abre y cierra, en 24 horas, lado a lado. Abrir y cerrar a la misma hora es no cerrar. */
export function HourFields({
  opensAt,
  closesAt,
  onOpensAt,
  onClosesAt,
}: {
  opensAt: string;
  closesAt: string;
  onOpensAt: (time: string) => void;
  onClosesAt: (time: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', gap: space[3] }}>
      <View style={{ flex: 1 }}>
        <TextField
          label={t('comida.owner.opensAt')}
          help={t('comida.owner.hoursHelp')}
          value={opensAt}
          onChangeText={(text) => onOpensAt(maskTime(text))}
          keyboardType="number-pad"
          maxLength={5}
        />
      </View>
      <View style={{ flex: 1 }}>
        <TextField
          label={t('comida.owner.closesAt')}
          value={closesAt}
          onChangeText={(text) => onClosesAt(maskTime(text))}
          keyboardType="number-pad"
          maxLength={5}
        />
      </View>
    </View>
  );
}
