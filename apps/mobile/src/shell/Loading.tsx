import { useAnnouncement, useTheme } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator } from 'react-native';

/** Una carga normal acaba antes: enseñar algo solo sería un parpadeo. */
const DELAY_MS = 600;

/** La pantalla tarda en llegar: lo dice en vez de quedarse vacía. */
export function Loading({ color }: { color?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  // Android y la web lo leen por la región; iOS no.
  useAnnouncement(slow ? t('common.loading') : null);
  return slow ? (
    <ActivityIndicator
      color={color ?? colors.inkMuted}
      accessibilityRole="progressbar"
      accessibilityLabel={t('common.loading')}
      accessibilityLiveRegion="polite"
    />
  ) : null;
}
