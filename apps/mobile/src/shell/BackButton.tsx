import { IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Vuelve a la pantalla anterior o, si se entró directamente, a Inicio. */
export function BackButton() {
  const { t } = useTranslation();
  return (
    <IconButton
      icon="atras"
      label={t('common.back')}
      onPress={() => (router.canGoBack() ? router.back() : router.navigate('/inicio'))}
    />
  );
}
