import type { BankStatus } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';
import { Home } from './Home';
import { OpenAccount } from './OpenAccount';

/** Por qué no puede usar Banco entero, si no puede: solo le queda sacar su dinero. */
const limitOf = (status: BankStatus) =>
  status.restricted ? 'restricted' : status.verified ? null : 'unverified';

/** Portada de Banco: abrir la cuenta si aún no la hay (BAN-01) y, si la hay, saldo y movimientos. */
export default function BancoPillar() {
  const { t } = useTranslation();
  const { data: status, failed, reload } = useFocusedResource(bancoApi.status);
  return (
    <View testID="lumen-pillar-module:banco" style={{ flex: 1 }}>
      {status?.account ? <Home account={status.account} limited={limitOf(status)} /> : null}
      {status && !status.account ? (
        <OpenAccount status={status} onOpened={() => void reload()} />
      ) : null}
      {!status ? (
        <Screen
          header={<ScreenHeader title={t('banco.title')} big />}
          onRefresh={reload}
          failed={failed}
          loading={!failed}
        >
          {null}
        </Screen>
      ) : null}
    </View>
  );
}
