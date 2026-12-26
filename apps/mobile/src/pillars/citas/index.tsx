import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { Discover } from './Discover';
import { RemoveProfile } from './RemoveProfile';
import { Welcome } from './Welcome';

/**
 * Portada de Citas: alta si aún no hay perfil o falta verificar la identidad (CIT-03) y, si lo hay,
 * Descubrir (CIT-05). Un perfil retirado por moderación lo dice y lleva a la decisión.
 */
export default function CitasPillar() {
  const { t } = useTranslation();
  const { data: status, failed, reload } = useFocusedResource(citasApi.status);
  return (
    <View testID="lumen-pillar-module:citas" style={{ flex: 1 }}>
      {status?.removed ? (
        <Screen header={<ScreenHeader big title={t('nav.citas')} />}>
          <EmptyState
            icon="escudo-alerta"
            title={t('citas.retiredTitle')}
            text={t('citas.retiredText')}
            action={
              <Button
                label={t('citas.retiredOpen')}
                onPress={() => router.push('/seguridad/denuncias')}
              />
            }
          />
          {status.profile ? <RemoveProfile onRemoved={() => void reload()} /> : null}
        </Screen>
      ) : status?.profile && status.verified ? (
        <Discover visibility={status.visibility} onChanged={() => void reload()} />
      ) : status ? (
        <Welcome verified={status.verified} hasProfile={status.profile !== null} />
      ) : (
        <Screen
          failed={failed}
          loading={!failed}
          onRefresh={reload}
          header={<ScreenHeader big title={t('nav.citas')} />}
        >
          {null}
        </Screen>
      )}
    </View>
  );
}
