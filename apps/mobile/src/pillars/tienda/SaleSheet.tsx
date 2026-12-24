import { TRACKING_MAX, type SellerOrder } from '@lumen/contracts';
import { Button, KeyValue, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { useFormatDate } from '@/shell/useFormatDate';
import { sellerApi } from './api';
import { itemTitle } from './texts';

/** Una venta: a dónde va, cuánto se cobra por ella y lo que toca hacer (enviar o devolver). */
export function SaleSheet({
  order,
  onChanged,
  onClose,
}: {
  order: SellerOrder;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'long' });
  const [tracking, setTracking] = useState('');
  const act = useAction(async (action: 'ship' | 'reject' | 'acceptReturn') => {
    await (action === 'ship' ? sellerApi.ship(order.id, tracking) : sellerApi[action](order.id));
    await onChanged();
  });
  const { id, status, adCommissionCents, netCents, totalCents } = order;
  return (
    <Sheet visible title={t(`tienda.sell.status.${status}`)} onClose={onClose}>
      <View>
        {order.items.map((item) => (
          <Text key={`${id}-${item.productId}-${item.variantName}`}>{itemTitle(item)}</Text>
        ))}
      </View>
      <View>
        {order.address ? (
          <KeyValue label={t('tienda.address')} value={`${order.recipient}, ${order.address}`} />
        ) : null}
        {order.tracking ? <KeyValue label={t('tienda.tracking')} value={order.tracking} /> : null}
        <KeyValue label={t('tienda.sell.paidByBuyer')} value={euros(totalCents)} />
        <KeyValue
          label={t('tienda.sell.commission')}
          value={euros(totalCents - netCents - adCommissionCents)}
        />
        {adCommissionCents ? (
          <KeyValue label={t('tienda.sell.adCommission')} value={euros(adCommissionCents)} />
        ) : null}
        <KeyValue label={t('tienda.sell.net')} value={euros(netCents)} last strong />
      </View>
      {act.error ? <Text tone="danger">{act.error}</Text> : null}
      {status === 'preparando' ? (
        <View style={{ gap: space[3] }}>
          <Text variant="bodySm" tone="inkMuted">
            {t('tienda.sell.shipBy', { date: day(order.shipBy) })}
          </Text>
          <TextField
            label={t('tienda.tracking')}
            help={t('common.optional')}
            value={tracking}
            onChangeText={setTracking}
            maxLength={TRACKING_MAX}
            autoCorrect={false}
          />
          <Button
            label={t('tienda.sell.ship')}
            block
            loading={act.busy}
            onPress={() => void act.run('ship')}
          />
          <Button
            label={t('tienda.sell.reject')}
            variant="ghost"
            block
            onPress={act.busy ? undefined : () => void act.run('reject')}
          />
        </View>
      ) : null}
      {status === 'devolucion' ? (
        <View style={{ gap: space[3] }}>
          {order.returnText ? <Text>{`«${order.returnText}»`}</Text> : null}
          <Text variant="bodySm" tone="inkMuted">
            {t('tienda.sell.returnText')}
          </Text>
          <Button
            label={t('tienda.sell.acceptReturn')}
            block
            loading={act.busy}
            onPress={() => void act.run('acceptReturn')}
          />
        </View>
      ) : null}
    </Sheet>
  );
}
