import { announce, Button, EmptyState, ListItem, StatusText } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { bancoApi } from './api';

/**
 * Comercios bloqueados (BAN-07): sus cobros con tarjeta se rechazan. Se bloquean desde el detalle
 * de un pago con tarjeta y aquí se desbloquean.
 */
export default function BlockedMerchants() {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium' });
  const { data, failed, reload } = useFocusedResource(bancoApi.blockedMerchants);
  const unblock = useAction(async (merchant: string) => {
    await bancoApi.unblockMerchant(merchant);
    announce(t('banco.said.merchantUnblocked', { merchant }));
    await reload();
  });
  const list = data?.merchants ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.blockedMerchants')} leading={<BackButton />} />}
    >
      {data && !list.length ? (
        <EmptyState
          icon="escudo-alerta"
          title={t('banco.noBlockedMerchants')}
          text={t('banco.noBlockedMerchantsText')}
        />
      ) : null}
      <StatusText message={unblock.error} />
      <View>
        {list.map(({ merchant, since }, i) => (
          <ListItem
            key={merchant}
            icon="escudo-alerta"
            title={merchant}
            subtitle={t('banco.blockedSince', { date: date(since) })}
            trailing={
              <Button
                label={t('banco.unblock')}
                variant="ghost"
                small
                accessibilityLabel={t('banco.unblockMerchant', { merchant })}
                onPress={() => void unblock.run(merchant)}
              />
            }
            last={i === list.length - 1}
          />
        ))}
      </View>
    </Screen>
  );
}
