import { IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/**
 * Vuelve a la pantalla anterior o, si se entró directamente, a Inicio. Con `onPress`, la pantalla
 * decide a dónde se vuelve (un paso atrás dentro de ella misma).
 */
export function BackButton({ onPress }: { onPress?: () => void }) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon="atras"
      label={t('common.back')}
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.navigate('/inicio')))}
    />
  );
}
