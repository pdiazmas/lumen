import { EmptyState, IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Pantalla provisional: su contenido llega en la fase del plan que la implementa. */
export default function Pantalla() {
  const { t } = useTranslation();
  const name = t('nav.notificaciones');
  return (
    <Screen
      header={
        <ScreenHeader
          title={name}
          leading={
            <IconButton
              icon="atras"
              label={t('common.back')}
              onPress={() => (router.canGoBack() ? router.back() : router.navigate('/inicio'))}
            />
          }
        />
      }
    >
      <EmptyState
        icon="notificacion"
        title={t('pillar.soonTitle', { pillar: name })}
        text={t('pillar.soonText')}
      />
    </Screen>
  );
}
