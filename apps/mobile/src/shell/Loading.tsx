import { space, useTheme } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

/** Una carga corta no llega a enseñar nada: así la pantalla no parpadea. */
const DELAY_MS = 250;

/** Se está cargando la pantalla. */
export function Loading({ color }: { color?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <View style={{ paddingVertical: space[8], alignItems: 'center' }}>
      <ActivityIndicator
        color={color ?? colors.inkMuted}
        accessibilityLabel={t('common.loading')}
      />
    </View>
  );
}
