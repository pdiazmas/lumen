import type { ShopOrder } from '@lumen/contracts';
import { KeyValue, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ProgressBar } from '@/shell/ProgressBar';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';
import { OrderActions, ReceivedButton } from './OrderActions';
import { ProductRow } from './ProductRow';
import { itemTitle } from './texts';

/** Cuánto del camino lleva: solo mientras el pedido va hacia quien compró. */
const PROGRESS: Partial<Record<ShopOrder['status'], number>> = {
  preparando: 1 / 3,
  enviado: 2 / 3,
  entregado: 1,
};

/** Seguimiento de una compra (TIE-04): dónde está, qué lleva y qué se puede hacer ahora. */
export default function Order() {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'long' });
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    data: order,
    failed,
    missing,
    reload,
  } = useFocusedResource(useCallback(() => tiendaApi.order(id), [id]));
  if (!order) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        missing={missing}
        header={<ScreenHeader title={t('tienda.order')} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  }
  const { status, shopName } = order;
  const progress = PROGRESS[status];
  return (
    <Screen
      onRefresh={reload}
      header={<ScreenHeader title={shopName} leading={<BackButton />} />}
      footer={status === 'enviado' ? <ReceivedButton orderId={id} onDone={reload} /> : undefined}
    >
      <View style={{ gap: space[2] }}>
        <Text variant="displayXl" accessibilityRole="header">
          {t(`tienda.status.${status}`)}
        </Text>
        <Text tone="inkMuted">
          {t(`tienda.statusText.${status}`, {
            shop: shopName,
            date: day(order.shipBy),
            amount: euros(order.totalCents),
          })}
        </Text>
        {progress ? <ProgressBar value={progress} tone="ink" /> : null}
      </View>
      <View>
        {order.items.map((item, i) => (
          <ProductRow
            key={`${item.productId}-${item.variantName}`}
            photoId={item.photoId}
            title={itemTitle(item)}
            amount={euros(item.unitPriceCents * item.quantity)}
            last={i === order.items.length - 1}
            onPress={() =>
              router.push({ pathname: '/tienda/producto/[id]', params: { id: item.productId } })
            }
          />
        ))}
      </View>
      <View>
        {order.tracking ? <KeyValue label={t('tienda.tracking')} value={order.tracking} /> : null}
        <KeyValue label={t('tienda.address')} value={`${order.recipient}, ${order.address}`} />
        <KeyValue label={t('tienda.shipping')} value={euros(order.shippingCents)} />
        <KeyValue label={t('tienda.total')} value={euros(order.totalCents)} last strong />
      </View>
      <OrderActions order={order} onDone={reload} />
    </Screen>
  );
}
