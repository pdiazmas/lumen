import type { ShopOrder } from '@lumen/contracts';
import { Button, KeyValue, Text, space } from '@lumen/ui';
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
import { CopyRow } from './CopyRow';
import { OrderActions, ReceivedButton } from './OrderActions';
import { ProductRow } from './ProductRow';
import { RowSkeleton } from './skeletons';
import { itemTitle, openProduct, orderNumber, useOrderText } from './texts';

/** Cuánto del camino lleva: solo mientras el pedido va hacia quien compró. */
const PROGRESS: Partial<Record<ShopOrder['status'], number>> = {
  preparando: 1 / 3,
  enviado: 2 / 3,
  entregado: 1,
};

/** Lo comprado, cada cosa con su ficha y, si ya ha llegado, con «Opinar». */
function Items({ order: { items, status } }: { order: ShopOrder }) {
  const { t } = useTranslation();
  const euros = useEuros();
  return (
    <View>
      {items.map((item, i) => (
        <ProductRow
          key={`${item.productId}-${item.variantName}`}
          photoId={item.photoId}
          title={itemTitle(item)}
          subtitle={euros(item.unitPriceCents * item.quantity)}
          last={i === items.length - 1}
          onPress={() => openProduct(item.productId)}
          trailingControl
          trailing={
            status === 'entregado' ? (
              <Button
                label={t('tienda.rate')}
                accessibilityLabel={t('tienda.rateName', { name: item.name })}
                variant="secondary"
                small
                onPress={() =>
                  router.push({
                    pathname: '/tienda/producto/[id]',
                    params: { id: item.productId, opinar: '1' },
                  })
                }
              />
            ) : undefined
          }
        />
      ))}
    </View>
  );
}

/** Los datos del pedido: números, fechas, direcciones y lo pagado. */
function Details({ order }: { order: ShopOrder }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'medium' });
  const dates = [
    ['bought', order.createdAt],
    ['shipped', order.shippedAt],
    ['delivered', order.deliveredAt],
  ] as const;
  return (
    <View>
      {order.returnAddress && !order.returnSentAt ? (
        <CopyRow label={t('tienda.returnTo')} value={`${order.shopName}, ${order.returnAddress}`} />
      ) : null}
      {order.tracking ? <CopyRow label={t('tienda.tracking')} value={order.tracking} /> : null}
      {order.returnTracking ? (
        <CopyRow label={t('tienda.returnTracking')} value={order.returnTracking} />
      ) : null}
      <KeyValue label={t('tienda.orderNumber')} value={orderNumber(order.id)} />
      {dates.map(([key, date]) =>
        date ? <KeyValue key={key} label={t(`tienda.${key}`)} value={day(date)} /> : null,
      )}
      {order.address ? (
        <KeyValue label={t('tienda.address')} value={`${order.recipient}, ${order.address}`} />
      ) : null}
      <KeyValue label={t('tienda.shipping')} value={euros(order.shippingCents)} />
      <KeyValue label={t('tienda.total')} value={euros(order.totalCents)} last strong />
    </View>
  );
}

/** Seguimiento de una compra (TIE-04): dónde está, qué lleva y qué se puede hacer ahora. */
export default function Order() {
  const { t } = useTranslation();
  const describe = useOrderText();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    data: order,
    failed,
    missing,
    reload,
    replace,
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
        <RowSkeleton rows={3} />
      </Screen>
    );
  }
  const { status, shopName } = order;
  const progress = PROGRESS[status];
  // También con una reclamación en marcha: si al final llega, se dice y se cierra.
  const arriving = status === 'enviado' || (status === 'incidencia' && !order.disputeText);
  return (
    <Screen
      onRefresh={reload}
      header={<ScreenHeader title={shopName} leading={<BackButton />} />}
      footer={arriving ? <ReceivedButton order={order} onChanged={replace} /> : undefined}
    >
      <View style={{ gap: space[2] }}>
        <Text variant="displayXl" accessibilityRole="header">
          {t(`tienda.status.${status}`)}
        </Text>
        <Text tone="inkMuted">{describe(order)}</Text>
        {order.disputeText ? (
          <Text>{t('tienda.shopSays', { shop: shopName, text: order.disputeText })}</Text>
        ) : null}
        {progress ? <ProgressBar value={progress} tone="ink" /> : null}
      </View>
      <Items order={order} />
      <Details order={order} />
      <OrderActions order={order} onChanged={replace} />
      <Button
        label={t('tienda.help')}
        variant="ghost"
        centered
        onPress={() =>
          router.push({
            pathname: '/ayuda/nuevo',
            params: {
              tema: 'tienda',
              asunto: t('tienda.helpSubject', { number: orderNumber(id) }),
            },
          })
        }
      />
    </Screen>
  );
}
