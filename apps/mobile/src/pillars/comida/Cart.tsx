import {
  ADDRESSES_MAX,
  ADDRESS_LABEL_MAX,
  ADDRESS_MAX,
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
  StatusText,
  Switch,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { AlreadyPlaced } from '@/purchases/AlreadyPlaced';
import { PAYMENT_ERRORS } from '@/purchases/errors';
import { useEuros } from '@/purchases/useEuros';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { usePayButton } from '@/purchases/usePayButton';
import { QuantityStepper } from '@/shell/QuantityStepper';
import { haptic } from '@/shell/haptics';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import {
  clearCart,
  dropOrdered,
  joinGroup,
  leaveGroup,
  priceCart,
  setDelivery,
  setLine,
  setMode,
  setPart,
  useCart,
} from './cartStore';
import { FoodTerms } from './FoodTerms';
import { GroupNotice } from './GroupNotice';
import { ModeChips } from './ModeChips';
import { cancellationText, useAllergenLine } from './texts';

const ADDRESS_MIN = 5;
const CART_PATH = '/comida/carrito';

const ORDER_ERRORS = {
  ...PAYMENT_ERRORS,
  CONFLICT: 'comida.cartOutdated',
  LIMIT_REACHED: 'comida.cancelledToo',
};
const PART_ERRORS = { ...ORDER_ERRORS, LIMIT_REACHED: 'comida.partsLimit' };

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
    missing,
    reload,
  } = useFocusedResource(
    useCallback(
      async () => (restaurantId ? comidaApi.restaurant(restaurantId) : null),
      [restaurantId],
    ),
  );
  const { data: saved } = useFocusedResource(comidaApi.addresses);
  const { address } = cart.delivery;
  const [keeping, setKeeping] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** El pedido de un intento anterior que sí llegó. */
  const [placedId, setPlacedId] = useState<string | null>(null);
  const { groupId } = cart;
  const { instructions, contactless } = groupId ? cart.part : cart.delivery;
  const setHandover = groupId ? setPart : setDelivery;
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
      priced?.lines.map(({ dishId, quantity, note, dish: { name, allergens, traces, diets } }) => ({
        dishId,
        quantity,
        note,
        // Lo que se ve aquí: si el plato cambia antes de pagar, no se cobra.
        seen: { name, allergens, traces, diets },
      })) ?? [],
    address: delivery ? (group?.address ?? address.trim()) : '',
    instructions: delivery ? instructions.trim() : '',
    contactless: delivery && contactless,
    expectedTotalCents: priced?.totalCents ?? 0,
    ...(groupId ? { groupId } : {}),
  };
  /** Una dirección nueva se puede guardar al pagar; su nombre se cambia en «Mis direcciones». */
  const toKeep = {
    label: order.address.slice(0, ADDRESS_LABEL_MAX).trim(),
    line: order.address,
    instructions: order.instructions,
    contactless,
  };
  const canKeep =
    delivery &&
    !groupId &&
    !!saved &&
    order.address.length >= ADDRESS_MIN &&
    saved.addresses.length < ADDRESSES_MAX &&
    !saved.addresses.some(({ line }) => line === order.address);
  const openGroup = useAction(async () => {
    const opened = await comidaApi.openGroup({
      restaurantId: order.restaurantId,
      mode: order.mode,
      address: order.address,
    });
    joinGroup(opened);
    router.push({ pathname: '/comida/grupo/[id]', params: { id: opened.id } });
  });
  const seeOrder = (id: string) => {
    const target = { pathname: '/comida/pedido/[id]', params: { id } } as const;
    // Como pestaña de Comida, el carrito no se sustituye: «Atrás» saldría del pilar.
    if (path === CART_PATH) router.replace(target);
    else router.push(target);
  };
  const pay = useMoneyAction(
    `comida:${order.restaurantId}`,
    async (body: typeof order, idempotencyKey) => {
      const placed = await comidaApi.createOrder({ ...body, idempotencyKey });
      // El pedido ya está pagado: si la dirección no se guarda, se vuelve a ofrecer en el siguiente.
      if (canKeep && keeping) void comidaApi.saveAddress(toKeep).catch(() => undefined);
      setConfirming(false);
      clearCart();
      // Recién hecho está por aceptar: si ya va por delante, es el de un intento anterior.
      if (placed.status !== 'recibido') return setPlacedId(placed.id);
      haptic.success();
      seeOrder(placed.id);
    },
    groupId ? PART_ERRORS : ORDER_ERRORS,
    {
      // La carta, el horario o quién paga el envío del grupo han cambiado: se enseña lo de ahora.
      onConflict: () => Promise.all([reload(), reloadGroup()]),
      wasDone: async (idempotencyKey) => {
        const [id] = (await comidaApi.placed(idempotencyKey)).orderIds;
        if (!id) return false;
        dropOrdered(await comidaApi.order(id));
        setConfirming(false);
        setPlacedId(id);
        return true;
      },
    },
  );
  const payButton = usePayButton(pay, {
    label: t('comida.confirmPay'),
    onPay: () => void pay.run(order),
    onClose: () => setConfirming(false),
  });
  const header = <ScreenHeader title={t('comida.cart')} leading={<BackButton />} />;

  if (placedId) {
    const see = () => {
      setPlacedId(null);
      seeOrder(placedId);
    };
    const onCart = cart.lines.length ? () => setPlacedId(null) : undefined;
    return <AlreadyPlaced header={header} onSee={see} onCart={onCart} />;
  }
  if (!restaurant || !priced?.lines.length) {
    // De un local que ha cerrado no hay nada que esperar: es un carrito vacío.
    const pending = !!restaurantId && !restaurant && !missing;
    return (
      <Screen
        header={header}
        onRefresh={reload}
        failed={pending && failed}
        loading={pending && !failed}
      >
        {pending ? null : (
          <EmptyState
            icon="carrito"
            title={t('comida.emptyCart')}
            text={
              priced?.gone.length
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
  const handover = (
    <>
      <TextField
        label={t('comida.instructions')}
        help={t('comida.instructionsHelp')}
        value={instructions}
        onChangeText={(text) => setHandover({ instructions: text })}
        maxLength={ORDER_NOTE_MAX}
      />
      <Switch
        label={t('comida.contactless')}
        description={t('comida.contactlessText')}
        value={contactless}
        onChange={(value) => setHandover({ contactless: value })}
        last
      />
    </>
  );
  const confirm = () => {
    pay.reset();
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
        <View style={{ gap: space[3] }}>
          <KeyValue
            label={t(delivery ? 'comida.delivery' : 'comida.pickupAt')}
            value={delivery ? group.address : restaurant.address}
            last
          />
          {delivery ? handover : null}
        </View>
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
          {handover}
          {canKeep ? (
            <Switch
              label={t('comida.keepAddress')}
              description={t('comida.keepAddressText')}
              value={keeping}
              onChange={setKeeping}
              last
            />
          ) : null}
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
      <FoodTerms />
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
      <StatusText message={openGroup.error} />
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
            value: cancellationText({ deliveryFeeCents: priced.deliveryFeeCents, groupId }, t),
          },
        ]}
        {...payButton}
        cancelLabel={t('common.cancel')}
        note={t('comida.consumerNote')}
      />
    </Screen>
  );
}
