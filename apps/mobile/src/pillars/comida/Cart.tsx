import {
  ADDRESS_MAX,
  ORDER_ACCEPT_MINUTES,
  ORDER_NOTE_MAX,
  ORDER_QUANTITY_MAX,
  type Address,
} from '@lumen/contracts';
import {
  Button,
  Chip,
  EmptyState,
  KeyValue,
  ListItem,
  PaymentSheet,
  SecurityAlert,
  Switch,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { randomUUID } from 'expo-crypto';
import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { QuantityStepper } from '@/shell/QuantityStepper';
import { haptic } from '@/shell/haptics';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import {
  clearCart,
  forgetPaymentKey,
  joinGroup,
  leaveGroup,
  paymentKey,
  priceCart,
  setDelivery,
  setLine,
  setMode,
  unansweredPayment,
  useCart,
} from './cartStore';
import { GroupNotice } from './GroupNotice';
import { ModeChips } from './ModeChips';
import { useAllergenLine } from './texts';

const ADDRESS_MIN = 5;
const CART_PATH = '/comida/carrito';

interface Refusal {
  text: string;
  /** A dónde ir a arreglarlo; el carrito se queda como está. */
  fix?: { label: string; href: Href };
}
/**
 * Rechazos que reintentar no arregla: se cierra la hoja de pago y el carrito dice qué hacer. El
 * resto (sin conexión, un fallo suelto) se queda en la hoja, donde se puede volver a pagar.
 */
const REFUSALS: Partial<Record<ApiError['code'], Refusal>> = {
  CONFLICT: { text: 'comida.cartOutdated' },
  FORBIDDEN: { text: 'comida.cannotOrder' },
  INSUFFICIENT_FUNDS: {
    text: 'comida.noFunds',
    fix: { label: 'banco.topup', href: '/banco/recargar' },
  },
  NOT_FOUND: { text: 'comida.needsAccount', fix: { label: 'comida.openBank', href: '/banco' } },
};

const deliverTo = ({ line, instructions, contactless }: Address) =>
  setDelivery({ address: line, instructions, contactless });

/**
 * Carrito y pago (m-com-carrito, m-com-pago; COM-10, 11, 24, 33). Los precios salen de la carta de
 * ahora y el pago pasa por la hoja de pago: el servidor cobra con la Cartera lo mismo que se ve.
 */
export default function Cart() {
  const { t } = useTranslation();
  const euros = useEuros();
  const allergenLine = useAllergenLine();
  const path = usePathname();
  const cart = useCart();
  const { restaurantId } = cart;
  const {
    data: restaurant,
    failed,
    reload,
  } = useFocusedResource(
    useCallback(
      async () => (restaurantId ? comidaApi.restaurant(restaurantId) : null),
      [restaurantId],
    ),
  );
  const { data: saved } = useFocusedResource(comidaApi.addresses);
  const { address, instructions, contactless } = cart.delivery;
  const [confirming, setConfirming] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const { groupId } = cart;
  const {
    data: group,
    missing: groupGone,
    reload: reloadGroup,
  } = useFocusedResource(
    useCallback(async () => (groupId ? comidaApi.group(groupId) : null), [groupId]),
  );
  const priced = restaurant ? priceCart(cart, restaurant, group) : null;
  const delivery = priced?.mode === 'domicilio';
  // Con una sola dirección guardada, es esa; una vez puesta, la persona manda.
  const suggested = useRef(false);
  const only = saved?.addresses.length === 1 ? saved.addresses[0] : undefined;
  useEffect(() => {
    if (!only || suggested.current) return;
    suggested.current = true;
    if (!useCart.getState().delivery.address) deliverTo(only);
  }, [only]);
  const order = {
    restaurantId: restaurantId ?? '',
    mode: priced?.mode ?? cart.mode,
    items:
      priced?.lines.map(({ dishId, quantity, note, dish: { allergens, traces } }) => ({
        dishId,
        quantity,
        note,
        // Lo que se ve aquí: si el plato cambia de alérgenos antes de pagar, no se cobra.
        seen: { allergens, traces },
      })) ?? [],
    address: delivery ? (group?.address ?? address.trim()) : '',
    instructions: delivery ? instructions.trim() : '',
    contactless: delivery && contactless,
    expectedTotalCents: priced?.totalCents ?? 0,
    ...(groupId ? { groupId } : {}),
  };
  const openGroup = useAction(async () => {
    const opened = await comidaApi.openGroup({
      restaurantId: order.restaurantId,
      mode: order.mode,
      address: order.address,
    });
    joinGroup(opened);
    router.push({ pathname: '/comida/grupo/[id]', params: { id: opened.id } });
  });
  const pay = useAction(async () => {
    try {
      const signature = JSON.stringify(order);
      const unanswered = unansweredPayment(signature);
      if (unanswered) {
        const { order: placed } = await comidaApi.settleAttempt({ idempotencyKey: unanswered });
        forgetPaymentKey();
        if (placed) {
          setConfirming(false);
          setRefusal({
            text: 'comida.alreadyPaid',
            fix: {
              label: 'comida.seeOrder',
              href: { pathname: '/comida/pedido/[id]', params: { id: placed.id } },
            },
          });
          return;
        }
      }
      const idempotencyKey = paymentKey(signature, randomUUID);
      const placed = await comidaApi.createOrder({ ...order, idempotencyKey });
      setConfirming(false);
      clearCart();
      haptic.success();
      const target = { pathname: '/comida/pedido/[id]', params: { id: placed.id } } as const;
      // Como pestaña de Comida, el carrito no se sustituye: «Atrás» saldría del pilar.
      if (path === CART_PATH) router.replace(target);
      else router.push(target);
    } catch (error) {
      const refused = error instanceof ApiError ? REFUSALS[error.code] : undefined;
      if (!refused) throw error;
      setConfirming(false);
      setRefusal(refused);
      if (refused === REFUSALS.CONFLICT) {
        forgetPaymentKey();
        await Promise.all([reload(), reloadGroup()]);
      }
    }
  });
  const header = <ScreenHeader title={t('comida.cart')} leading={<BackButton />} />;

  if (!restaurant || !priced?.lines.length) {
    const waiting = restaurantId && !restaurant && !failed;
    return (
      <Screen header={header}>
        {waiting ? null : (
          <EmptyState
            icon={failed ? 'sin-conexion' : 'carrito'}
            title={t(failed ? 'comida.loadFailed' : 'comida.emptyCart')}
            text={
              failed
                ? undefined
                : priced?.gone.length
                  ? t('comida.gone', { list: priced.gone.join(', ') })
                  : t('comida.emptyCartText')
            }
            action={
              <Button
                label={t('comida.seeRestaurants')}
                variant="secondary"
                onPress={() => router.dismissTo('/comida')}
              />
            }
          />
        )}
      </Screen>
    );
  }
  const located = !delivery || order.address.length >= ADDRESS_MIN;
  // Sin saber cómo va el grupo no se sabe a dónde se entrega ni quién paga el envío.
  const ready = restaurant.open && located && (!groupId || group?.open === true);
  // El botón dice qué falta: la explicación, más abajo, puede no verse.
  const blocked = !restaurant.open
    ? 'comida.cartClosed'
    : located
      ? 'comida.pay'
      : 'comida.pickAddress';
  const confirm = () => {
    setRefusal(null);
    setConfirming(true);
  };
  return (
    <Screen
      header={header}
      footer={
        <Button
          label={t(blocked, { amount: euros(priced.totalCents) })}
          block
          onPress={ready ? confirm : undefined}
        />
      }
    >
      <View style={{ gap: space[3] }}>
        <Text variant="titleLg" accessibilityRole="header">
          {restaurant.name}
        </Text>
        <View style={{ alignItems: 'flex-start' }}>
          <Button
            label={t('comida.addMore')}
            icon="anadir"
            variant="secondary"
            small
            onPress={() =>
              router.push({ pathname: '/comida/restaurante/[id]', params: { id: restaurant.id } })
            }
          />
        </View>
        {group || groupGone ? (
          <GroupNotice group={group} onLeave={leaveGroup} />
        ) : restaurant.delivery && restaurant.pickup ? (
          <ModeChips mode={priced.mode} onChange={setMode} />
        ) : (
          <Text tone="inkMuted">{t(`comida.only.${priced.mode}`)}</Text>
        )}
        {restaurant.open ? null : <Text tone="danger">{t('comida.closedNow')}</Text>}
      </View>
      {refusal ? (
        <SecurityAlert
          tone="warning"
          title={t('comida.notOrdered')}
          text={t(refusal.text)}
          actions={
            refusal.fix ? (
              <Button
                label={t(refusal.fix.label)}
                variant="secondary"
                small
                onPress={() => router.push(refusal.fix!.href)}
              />
            ) : undefined
          }
        />
      ) : null}
      {priced.gone.length ? (
        <SecurityAlert
          tone="info"
          title={t('comida.goneTitle')}
          text={t('comida.gone', { list: priced.gone.join(', ') })}
        />
      ) : null}
      <View>
        {priced.lines.map((line) => (
          <View key={line.dishId} style={{ paddingBottom: space[3] }}>
            <ListItem
              title={line.dish.name}
              subtitle={euros(line.dish.priceCents * line.quantity)}
              trailing={
                <QuantityStepper
                  max={ORDER_QUANTITY_MAX}
                  name={line.dish.name}
                  value={line.quantity}
                  onChange={(quantity) => setLine(restaurant.id, { ...line, quantity })}
                />
              }
              last
            />
            {line.note ? <Text variant="bodySm">{line.note}</Text> : null}
            <Text variant="bodySm" tone="inkMuted">
              {allergenLine(line.dish)}
            </Text>
          </View>
        ))}
      </View>
      {group ? (
        <KeyValue
          label={t(delivery ? 'comida.delivery' : 'comida.pickupAt')}
          value={delivery ? group.address : restaurant.address}
          last
        />
      ) : delivery ? (
        <View style={{ gap: space[3] }}>
          <Text variant="titleSm" accessibilityRole="header">
            {t('comida.delivery')}
          </Text>
          {saved?.addresses.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {saved.addresses.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  icon="ubicacion"
                  selected={item.line === address}
                  onPress={() => deliverTo(item)}
                />
              ))}
            </View>
          ) : null}
          <TextField
            label={t('comida.address')}
            value={address}
            onChangeText={(text) => setDelivery({ address: text })}
            maxLength={ADDRESS_MAX}
            autoComplete="street-address"
          />
          <TextField
            label={t('comida.instructions')}
            help={t('comida.instructionsHelp')}
            value={instructions}
            onChangeText={(text) => setDelivery({ instructions: text })}
            maxLength={ORDER_NOTE_MAX}
          />
          <Switch
            label={t('comida.contactless')}
            description={t('comida.contactlessText')}
            value={contactless}
            onChange={(value) => setDelivery({ contactless: value })}
            last
          />
          <Button
            label={t('comida.manageAddresses')}
            variant="ghost"
            onPress={() => router.push('/comida/direcciones')}
          />
        </View>
      ) : (
        <KeyValue label={t('comida.pickupAt')} value={restaurant.address} last />
      )}
      <View>
        <KeyValue label={t('comida.subtotal')} value={euros(priced.subtotalCents)} />
        {delivery ? (
          <KeyValue label={t('comida.shipping')} value={euros(priced.deliveryFeeCents)} />
        ) : null}
        <KeyValue label={t('comida.total')} value={euros(priced.totalCents)} last strong />
      </View>
      {group ? null : (
        <Button
          label={t('comida.group.start')}
          icon="perfil"
          variant="ghost"
          loading={openGroup.busy}
          accessibilityHint={t('comida.group.startHint')}
          onPress={located && restaurant.open ? () => void openGroup.run() : undefined}
        />
      )}
      {openGroup.error ? <Text tone="danger">{openGroup.error}</Text> : null}
      <PaymentSheet
        visible={confirming}
        title={t('comida.confirmOrder')}
        amount={euros(priced.totalCents)}
        details={[
          { label: t('comida.restaurant'), value: restaurant.name },
          { label: t('comida.payment'), value: t('comida.wallet') },
          {
            label: t(delivery ? 'comida.delivery' : 'comida.pickupAt'),
            value: delivery ? order.address : restaurant.address,
          },
          {
            label: t('comida.cancellation'),
            value: t(delivery ? 'comida.cancellationDelivery' : 'comida.cancellationPickup', {
              count: ORDER_ACCEPT_MINUTES,
            }),
          },
        ]}
        confirmLabel={t('comida.confirmPay')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void pay.run()}
        // Con el cobro en marcha la hoja no se va: aún no se sabe si hay pedido.
        onClose={() => (pay.busy ? undefined : setConfirming(false))}
        loading={pay.busy}
        error={pay.error}
        note={t('comida.consumerNote')}
      />
    </Screen>
  );
}
