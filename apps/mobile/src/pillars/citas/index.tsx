import { EmptyState } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen } from '@/shell/Screen';
import { citasApi } from './api';
import { MyProfile } from './MyProfile';
import { Welcome } from './Welcome';

/** Portada de Citas: alta si aún no hay perfil (CIT-03) y, si lo hay, el perfil propio. */
export default function CitasPillar() {
  const { t } = useTranslation();
  const { data: status, failed } = useFocusedResource(citasApi.status);
  return (
    <View testID="lumen-pillar-module:citas" style={{ flex: 1 }}>
      {status?.profile ? <MyProfile profile={status.profile} /> : null}
      {status && !status.profile ? <Welcome verified={status.verified} /> : null}
      {!status && failed ? (
        <Screen>
          <EmptyState icon="sin-conexion" title={t('citas.loadFailed')} />
        </Screen>
      ) : null}
    </View>
  );
}
