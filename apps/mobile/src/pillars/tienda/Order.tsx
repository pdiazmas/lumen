import { shopOrderNumber, type ShopOrder } from '@lumen/contracts';
import { Button, KeyValue, SecurityAlert, StatusText, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { joinList } from '@/shell/joinList';
import { ProgressBar } from '@/shell/ProgressBar';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { useSayChange } from '@/shell/useSayChange';
import { tiendaApi } from './api';
import { CopyRow } from './CopyRow';
import { OrderActions, ReceivedButton } from './OrderActions';
import { ProductRow } from './ProductRow';
import { ReviewFromOrder } from './ReviewSheet';
import { RowSkeleton } from './skeletons';
import { itemTitle, openProduct, useOrderText } from './texts';
import { useOrderStep } from './useOrderStep';

/** Cuánto del camino lleva: solo mientras el pedido va hacia quien compró. */
const PROGRESS: Partial<Record<ShopOrder['status'], number>> = {
  preparando: 1 / 3,
  enviado: 2 / 3,
  entregado: 1,
};

/** Lo comprado, cada cosa con su ficha y, si ya ha llegado, con «Opinar». */
function Items({
  order: { items, status },
  onReviewed,
}: {
  order: ShopOrder;
  onReviewed: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [rating, setRating] = useState<string | null>(null);
  const [done, setDone] = useState<'saved' | 'removed' | null>(null);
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
                label={t(item.reviewed ? 'tienda.rated' : 'tienda.rate')}
                accessibilityLabel={t(item.reviewed ? 'tienda.ratedName' : 'tienda.rateName', {
                  name: item.name,
                })}
                variant="secondary"
                small
                onPress={() => setRating(item.productId)}
              />
            ) : undefined
          }
        />
      ))}
      <StatusText tone="ink" message={done ? t(`tienda.reviewDone.${done}`) : null} />
      {rating ? (
        <ReviewFromOrder
          productId={rating}
          onClose={() => setRating(null)}
          onChanged={(what) => {
            setDone(what);
            setRating(null);
            onReviewed();
          }}
        />
      ) : null}
    </View>
  );
}

/** LUMEN retiró algo que ya se había enviado: qué es, quién lo vendía y qué se puede hacer. */
function Recalled({ order: { items, shopName } }: { order: ShopOrder }) {
  const { t } = useTranslation();
  const recalled = items.filter((item) => item.recalled).map((item) => item.name);
  if (!recalled.length) return null;
  return (
    <SecurityAlert
      title={t('tienda.recalled', { names: joinList(recalled, t) })}
      text={t('tienda.recalledText', { shop: shopName })}
    />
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
  // Hasta que sale importa la fecha con la que se decidió comprar.
  const promised = order.status === 'preparando' && order.promisedBy;
  return (
    <View>
      {order.returnAddress && !order.returnSentAt ? (
        <CopyRow label={t('tienda.returnTo')} value={`${order.shopName}, ${order.returnAddress}`} />
      ) : null}
      {order.tracking ? <CopyRow label={t('tienda.tracking')} value={order.tracking} /> : null}
      {order.returnTracking ? (
        <CopyRow label={t('tienda.returnTracking')} value={order.returnTracking} />
      ) : null}
      <KeyValue label={t('tienda.orderNumber')} value={shopOrderNumber(order.id)} />
      {dates.map(([key, date]) =>
        date ? <KeyValue key={key} label={t(`tienda.${key}`)} value={day(date)} /> : null,
      )}
      {promised ? <KeyValue label={t('tienda.promised')} value={day(promised)} /> : null}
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
  const { id, hecha } = useLocalSearchParams<{ id: string; hecha?: string }>();
  const {
    data: order,
    failed,
    missing,
    reload,
    replace,
  } = useFocusedResource(useCallback(() => tiendaApi.order(id), [id]));
  const { take, moved } = useOrderStep(reload);
  // Al cambiar, el foco se queda donde estaba: se dice en qué ha quedado.
  useSayChange(order && `${t(`tienda.status.${order.status}`)}. ${describe(order)}`);
  if (!order) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        missing={missing}
        header={<ScreenHeader title={t('tienda.order')} leading={<BackButton />} />}
      >
        {failed ? null : <RowSkeleton rows={3} />}
      </Screen>
    );
  }
  const { status, shopName } = order;
  const progress = PROGRESS[status];
  // También con una reclamación en marcha: si al final llega, se dice y se cierra.
  const arriving = status === 'enviado' || status === 'incidencia';
  const actions = {
    order,
    onStep: (step: () => Promise<ShopOrder>) => take(async () => replace(await step())),
  };
  return (
    <Screen
      onRefresh={reload}
      stale={failed}
      // Tras un paso se vuelve arriba, donde pone en qué ha quedado.
      resetKey={`${status} ${order.returnSentAt} ${order.deadline}`}
      header={<ScreenHeader title={shopName} leading={<BackButton />} />}
      footer={arriving ? <ReceivedButton {...actions} /> : undefined}
    >
      <View style={{ gap: space[2] }}>
        <StatusText
          tone="ink"
          message={
            moved
              ? t('tienda.moved')
              : hecha && status === 'preparando'
                ? t('tienda.purchaseDone')
                : null
          }
        />
        {/* Con letra grande se encoge antes de partir una palabra. */}
        <Text
          variant="displayXl"
          accessibilityRole="header"
          adjustsFontSizeToFit
          numberOfLines={t(`tienda.status.${status}`).split(' ').length}
        >
          {t(`tienda.status.${status}`)}
        </Text>
        <Text tone="inkMuted">{describe(order)}</Text>
        {order.disputeText ? (
          <Text>{t('tienda.shopSays', { shop: shopName, text: order.disputeText })}</Text>
        ) : null}
        {order.decisionText ? (
          <Text>{t('tienda.lumenSays', { text: order.decisionText })}</Text>
        ) : null}
        {progress ? <ProgressBar value={progress} tone="ink" /> : null}
      </View>
      <Recalled order={order} />
      <Items order={order} onReviewed={() => void reload()} />
      <Details order={order} />
      <OrderActions {...actions} />
      <Button
        label={t('tienda.help')}
        variant="ghost"
        centered
        onPress={() =>
          router.push({
            pathname: '/ayuda/nuevo',
            params: {
              tema: 'tienda',
              asunto: t('tienda.helpSubject', { number: shopOrderNumber(id) }),
            },
          })
        }
      />
    </Screen>
  );
}
