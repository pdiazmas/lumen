import type { IssueStatus, Order } from '@lumen/contracts';
import {
  Button,
  Icon,
  IconButton,
  KeyValue,
  ListItem,
  StatusText,
  Text,
  radius,
  size,
  space,
  useTheme,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { usePolling } from '@/api/usePolling';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ProgressBar } from '@/shell/ProgressBar';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSayChange } from '@/shell/useSayChange';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { CancelSheet } from './CancelSheet';
import { IssueSheet } from './IssueSheet';
import { CourierTrack } from './CourierTrack';
import {
  claimUntil,
  isActive,
  issueReasonKey,
  shortCode,
  statusKey,
  useAllergenLine,
  useClock,
} from './texts';
import { orderTicket } from './ticket';
import { useRepeatOrder } from './useRepeatOrder';

/** Qué se le dice a quien reclamó, según en qué punto está la incidencia (SEG-28). */
const ISSUE_TEXT = {
  revision: 'comida.issue.pending',
  soporte: 'comida.issue.support',
  devuelta: 'comida.issue.done',
  denegada: 'comida.issue.denied',
} as const satisfies Record<IssueStatus, string>;

/** Cada cuánto se vuelve a mirar un pedido en marcha. */
const REFRESH_MS = 20_000;

/** Los pasos de un pedido con la hora a la que empieza cada uno. */
function stepsOf(order: Order) {
  const start = [
    { status: 'recibido', at: order.createdAt },
    { status: 'en-cocina', at: order.acceptedAt },
  ] as const;
  // Para recoger no hay reparto: el pedido acaba cuando está listo.
  return order.mode === 'domicilio'
    ? ([
        ...start,
        { status: 'en-camino', at: order.readyAt },
        { status: 'entregado', at: order.etaAt },
      ] as const)
    : ([...start, { status: 'listo', at: order.readyAt }] as const);
}

/** El paso en marcha se dice con palabras, no solo con la marca. */
function stepText(i: number, current: number, active: boolean) {
  if (i === current && active) return 'comida.stepNow';
  return i <= current ? 'comida.stepAt' : 'comida.stepAround';
}

function Steps({ order }: { order: Order }) {
  const { t } = useTranslation();
  const time = useClock();
  const steps = stepsOf(order);
  const { colors } = useTheme();
  const found = steps.findIndex((step) => step.status === order.status);
  // Un pedido ya recogido no tiene paso propio: todos están hechos.
  const current = found < 0 ? steps.length - 1 : found;
  const active = isActive(order);
  return (
    <View style={{ gap: space[4] }}>
      {/* En reparto ya hay una barra, la de quien lo trae. */}
      {order.courier ? null : <ProgressBar value={(current + 1) / steps.length} tone="ink" />}
      <View>
        {steps.map((step, i) => (
          <ListItem
            key={step.status}
            leading={
              i <= current ? (
                <Icon name="confirmar" />
              ) : (
                <View style={{ width: size.icon, alignItems: 'center' }}>
                  <View
                    style={{
                      width: space[2],
                      height: space[2],
                      borderRadius: radius.full,
                      backgroundColor: colors.borderStrong,
                    }}
                  />
                </View>
              )
            }
            title={t(`comida.status.${step.status}`)}
            subtitle={t(stepText(i, current, active), { time: time(step.at) })}
            last={i === steps.length - 1}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Dónde hay que ir a por el pedido, con la ficha del local a un toque. La dirección va en el pedido:
 * lo pagado se recoge aunque el local ya no se enseñe a nadie más.
 */
function PickupPlace({ restaurantId, venueAddress }: Pick<Order, 'restaurantId' | 'venueAddress'>) {
  const { t } = useTranslation();
  const { data } = useResource(
    useCallback(() => comidaApi.restaurant(restaurantId), [restaurantId]),
  );
  const address = data?.address ?? venueAddress;
  if (!address) return null;
  return (
    <ListItem
      icon="ubicacion"
      title={t('comida.pickupAt')}
      subtitle={address}
      chevron={!!data}
      last
      onPress={
        data
          ? () =>
              router.push({ pathname: '/comida/restaurante/[id]', params: { id: restaurantId } })
          : undefined
      }
    />
  );
}

/** Qué pasó con el dinero de un pedido cancelado. */
function cancelledText({ rejected, refundedCents }: Order) {
  if (rejected) return 'comida.rejectedText';
  return refundedCents ? 'comida.refundedText' : 'comida.nothingRefunded';
}

/**
 * Seguimiento de un pedido (m-com-seguimiento; COM-12): estado, hora estimada, pasos y ticket.
 * También es la ficha de un pedido anterior, desde la que se repite.
 */
export default function Tracking() {
  const { t } = useTranslation();
  const euros = useEuros();
  const time = useClock();
  const day = useFormatDate({ dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    data: order,
    failed,
    missing,
    reload,
  } = useFocusedResource(useCallback(() => comidaApi.order(id), [id]));
  const [cancelling, setCancelling] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const allergenLine = useAllergenLine();
  const active = order ? isActive(order) : false;
  usePolling(reload, REFRESH_MS, active);
  // El pedido avanza solo, sin que nadie toque nada.
  useSayChange(order ? t(statusKey(order)) : null);
  const { repeat, repeating, sheet } = useRepeatOrder();

  if (!order) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        missing={missing}
        header={<ScreenHeader title={t('comida.order')} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  }
  const delivery = order.mode === 'domicilio';
  const issueText = order.issue
    ? t(ISSUE_TEXT[order.issue.status ?? 'devuelta'], {
        reason: t(issueReasonKey(order.issue.reason, order.mode)),
        amount: euros(order.issue.refundCents),
      })
    : null;
  // El botón de reclamar ya no está: se dice por qué y a quién acudir.
  const tooLate =
    order.status === 'entregado' &&
    !order.canReport &&
    !order.issue &&
    Date.parse(claimUntil(order)) < Date.now();
  // Listo es ya, no «sobre las»: lo grande es que se puede ir a por él.
  const waiting = active && order.status !== 'listo';
  return (
    <Screen
      stale={failed}
      header={
        <ScreenHeader
          title={order.restaurantName}
          leading={<BackButton />}
          actions={
            <IconButton
              icon="compartir"
              label={t('comida.shareTicket')}
              onPress={() =>
                void Share.share({
                  message: orderTicket(order, { t, euros, date: day, allergenLine }),
                })
              }
            />
          }
        />
      }
      footer={
        active ? undefined : (
          <Button
            label={t('comida.repeat')}
            block
            loading={repeating !== null}
            onPress={() => repeat(order)}
          />
        )
      }
    >
      <View style={{ gap: space[1] }}>
        <Text variant="bodySm" tone="inkMuted">
          {waiting
            ? t(delivery ? 'comida.arrivesLabel' : 'comida.readyLabel')
            : t(`comida.mode.${order.mode}`)}
        </Text>
        <Text variant="displayXl" accessibilityRole="header">
          {waiting ? time(order.etaAt) : t(statusKey(order))}
        </Text>
        <Text variant="bodySm" tone="inkMuted">
          {waiting
            ? t(statusKey(order))
            : active
              ? t('comida.readySince', { time: time(order.readyAt) })
              : day(order.createdAt)}
          {' · '}
          {t('comida.orderCode', { code: shortCode(order.id) })}
        </Text>
        {order.status === 'cancelado' ? (
          <Text tone="inkMuted">
            {t(cancelledText(order), {
              amount: euros(order.refundedCents),
            })}
          </Text>
        ) : null}
        {issueText ? <Text tone="inkMuted">{issueText}</Text> : null}
        {order.issue?.answer ? <Text>{order.issue.answer}</Text> : null}
      </View>
      {order.groupId ? (
        <Button
          label={t('comida.group.see')}
          icon="perfil"
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/comida/grupo/[id]', params: { id: order.groupId! } })
          }
        />
      ) : null}
      {order.courier ? (
        <CourierTrack
          progress={order.courier.progress}
          minutesLeft={Math.max(1, Math.ceil((Date.parse(order.etaAt) - Date.now()) / 60_000))}
        />
      ) : null}
      {!delivery && active ? (
        <PickupPlace restaurantId={order.restaurantId} venueAddress={order.venueAddress} />
      ) : null}
      {order.status === 'cancelado' ? null : <Steps order={order} />}
      <View>
        {order.items.map((item, i) => (
          <View key={`${item.name}-${i}`}>
            <ListItem
              title={`${item.quantity} × ${item.name}`}
              amount={euros(item.unitPriceCents * item.quantity)}
              last={!!item.note || !!item.allergens || i === order.items.length - 1}
            />
            {item.note ? <Text variant="bodySm">{item.note}</Text> : null}
            {item.allergens && item.traces ? (
              <Text variant="bodySm" tone="inkMuted">
                {allergenLine({ allergens: item.allergens, traces: item.traces })}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <View>
        {delivery ? (
          <>
            {/* A los 30 días la dirección se borra. */}
            {order.address ? <KeyValue label={t('comida.delivery')} value={order.address} /> : null}
            {order.instructions ? (
              <KeyValue label={t('comida.instructions')} value={order.instructions} />
            ) : null}
            <KeyValue label={t('comida.shipping')} value={euros(order.deliveryFeeCents)} />
          </>
        ) : null}
        <KeyValue label={t('comida.total')} value={euros(order.totalCents)} last strong />
      </View>
      {order.cancellation.allowed ? (
        <Button
          label={t('comida.cancelOrder')}
          variant="secondary"
          block
          onPress={() => setCancelling(true)}
        />
      ) : null}
      {active && !order.cancellation.allowed ? (
        <Text variant="bodySm" tone="inkMuted" align="center">
          {t('comida.cannotCancel')}
        </Text>
      ) : null}
      {order.canReport ? (
        <View style={{ gap: space[2] }}>
          <Button
            label={t('comida.issue.open')}
            variant="secondary"
            block
            onPress={() => setReporting(true)}
          />
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('comida.issue.until', { when: day(claimUntil(order)) })}
          </Text>
        </View>
      ) : null}
      {tooLate || order.issue?.status === 'denegada' ? (
        <View style={{ gap: space[2] }}>
          {tooLate ? (
            <Text variant="bodySm" tone="inkMuted" align="center">
              {t('comida.issue.over')}
            </Text>
          ) : null}
          <Button
            label={t('comida.issue.write')}
            variant="ghost"
            onPress={() =>
              router.push({
                pathname: '/ayuda/nuevo',
                params: {
                  tema: 'comida',
                  asunto: `${t('comida.orderCode', { code: shortCode(order.id) })} · ${order.restaurantName}`,
                },
              })
            }
          />
        </View>
      ) : null}
      {order.status === 'entregado' && order.venueListed ? (
        <Button
          label={t(order.reviewed ? 'comida.changeReview' : 'comida.writeReview')}
          icon="estrella"
          variant="secondary"
          block
          onPress={() =>
            router.push({ pathname: '/comida/resenas/[id]', params: { id: order.restaurantId } })
          }
        />
      ) : null}
      {/* Donde estaba el botón, que es donde se está mirando al enviarla. */}
      {reported ? <StatusText tone="ink" message={issueText} /> : null}
      {sheet}
      {reporting ? (
        <IssueSheet
          order={order}
          onClose={() => setReporting(false)}
          onDone={() => {
            setReporting(false);
            setReported(true);
            void reload();
          }}
        />
      ) : null}
      {cancelling ? (
        <CancelSheet
          order={order}
          onClose={() => setCancelling(false)}
          onChanged={reload}
          onCancelled={() => {
            setCancelling(false);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
