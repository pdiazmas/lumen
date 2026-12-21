import { EmptyState } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen } from '@/shell/Screen';
import { bancoApi } from './api';
import { Home } from './Home';
import { OpenAccount } from './OpenAccount';

/** Portada de Banco: abrir la cuenta si aún no la hay (BAN-01) y, si la hay, saldo y movimientos. */
export default function BancoPillar() {
  const { t } = useTranslation();
  const { data: status, failed, reload } = useFocusedResource(bancoApi.status);
  return (
    <View testID="lumen-pillar-module:banco" style={{ flex: 1 }}>
      {status?.account ? <Home account={status.account} /> : null}
      {status && !status.account ? (
        <OpenAccount verified={status.verified} onOpened={() => void reload()} />
      ) : null}
      {!status && failed ? (
        <Screen>
          <EmptyState icon="sin-conexion" title={t('banco.loadFailed')} />
        </Screen>
      ) : null}
    </View>
  );
}
