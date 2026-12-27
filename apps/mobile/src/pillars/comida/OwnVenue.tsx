import { Button, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** En lugar de pedir o pagar, cuando el restaurante es de quien mira: por qué no y a dónde ir. */
export function OwnVenue({
  id,
  onLeave,
}: {
  id: string;
  /** Cierra la hoja en la que está: si no, taparía el panel. */
  onLeave?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space[3] }}>
      <Text variant="bodySm" tone="inkMuted" align="center">
        {t('comida.ownVenue')}
      </Text>
      <Button
        label={t('comida.owner.panel')}
        variant="secondary"
        block
        onPress={() => {
          onLeave?.();
          router.push({ pathname: '/comida/panel/[id]', params: { id } });
        }}
      />
    </View>
  );
}
