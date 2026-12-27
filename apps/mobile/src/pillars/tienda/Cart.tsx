import {
  PURCHASE_QUANTITY_MAX,
  SHIPPING_ADDRESS_MAX,
  type CartItems,
  type PurchaseLine,
} from '@lumen/contracts';
import { Button, EmptyState, KeyValue, PaymentSheet, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { AlreadyPlaced } from '@/purchases/AlreadyPlaced';
import { PAYMENT_ERRORS } from '@/purchases/errors';
import { useEuros } from '@/purchases/useEuros';
import { usePayButton } from '@/purchases/usePayButton';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { BackButton } from '@/shell/BackButton';
import { haptic } from '@/shell/haptics';
import { ListSection } from '@/shell/ListSection';
import { QuantityStepper } from '@/shell/QuantityStepper';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { tiendaApi } from './api';
import {
  emptyShopCart,
  priceShopCart,
  setQuantity,
  setShipping,
  useShopCart,
  type CartGroup,
} from './cartStore';
import { ProductRow } from './ProductRow';
import { useShippingText } from './texts';

const RECIPIENT_MIN = 2;
const ADDRESS_MIN = 5;
const PAY_ERRORS = { ...PAYMENT_ERRORS, CONFLICT: 'tienda.cartOutdated' };
const NOTHING: CartItems = { items: [] };

/** Precios y existencias de ahora; se vuelven a pedir si cambia qué hay, no cuántos. */
function useFreshCart(lines: PurchaseLine[]) {
  const ids = lines.map((line) => line.variantId).join();
  return useFocusedResource(
    useCallback(async () => (ids ? tiendaApi.cart(ids.split(',')) : NOTHING), [ids]),
  );
}

/** Sin nombre ni dirección escritos, propone los del último pedido. */
function useLastShipping() {
  const { data } = useFocusedResource(tiendaApi.orders);
  const last = data?.orders.find((order) => order.address);
  const recipient = last?.recipient;
  const address = last?.address;
  useEffect(() => {
    const cart = useShopCart.getState();
    if (address && !cart.address && !cart.recipient) setShipping({ recipient, address });
  }, [recipient, address]);
}

/** Lo de una tienda, con su envío: sale como un pedido aparte. */
function ShopLines({ shop, lines }: CartGroup) {
  const euros = useEuros();
  const shipping = useShippingText();
  return (
    <ListSection title={shop.name}>
      {lines.map((line) => (
        <ProductRow
          key={line.variantId}
          photoId={line.photoId}
          title={[line.productName, line.variantName].filter(Boolean).join(' · ')}
          subtitle={euros(line.priceCents * line.quantity)}
          trailingControl
          trailing={
            <QuantityStepper
              name={line.productName}
              value={line.quantity}
              max={Math.min(line.stock, PURCHASE_QUANTITY_MAX)}
              onChange={(quantity) => setQuantity(line.variantId, quantity)}
            />
          }
          last
        />
      ))}
      <Text variant="bodySm" tone="inkMuted">
        {shipping(shop.shippingCents)}
      </Text>
    </ListSection>
  );
}

/**
 * Carrito y pago de la Tienda (TIE-03): varias tiendas en una sola compra. El servidor vuelve a
 * calcular el total y solo cobra si coincide con el que se ve.
 */
export default function Cart() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { lines, recipient, address } = useShopCart();
  const { data, failed, reload } = useFreshCart(lines);
  useLastShipping();
  const [confirming, setConfirming] = useState(false);
  const [placed, setPlaced] = useState<string[] | null>(null);
  const cart = data && priceShopCart(lines, data.items);
  const purchase = {
    lines: cart?.lines ?? [],
    recipient: recipient.trim(),
    address: address.trim(),
    expectedTotalCents: cart?.totalCents ?? 0,
  };
  const ready =
    purchase.recipient.length >= RECIPIENT_MIN && purchase.address.length >= ADDRESS_MIN;
  const seeOrders = ([first, second]: string[]) =>
    router.replace(
      first && !second
        ? { pathname: '/tienda/pedido/[id]', params: { id: first } }
        : '/tienda/pedidos',
    );
  const pay = useMoneyAction(
    'tienda',
    async (body: typeof purchase, idempotencyKey) => {
      const { orders } = await tiendaApi.buy({ ...body, idempotencyKey });
      setConfirming(false);
      emptyShopCart();
      haptic.success();
      seeOrders(orders.map((order) => order.id));
    },
    PAY_ERRORS,
    {
      // Precio o existencias han cambiado: se enseña lo de ahora.
      onConflict: reload,
      wasDone: async (idempotencyKey) => {
        const { orderIds } = await tiendaApi.placed(idempotencyKey);
        if (!orderIds.length) return false;
        emptyShopCart();
        setPlaced(orderIds);
        return true;
      },
    },
  );
  const confirm = () => {
    pay.reset();
    setConfirming(true);
  };
  const payButton = usePayButton(pay, {
    label: t('tienda.confirmPay'),
    onPay: () => void pay.run(purchase),
    onClose: () => setConfirming(false),
  });
  const header = <ScreenHeader title={t('tienda.cart')} leading={<BackButton />} />;
  if (placed) return <AlreadyPlaced header={header} onSee={() => seeOrders(placed)} />;
  const empty = !lines.length || (cart && !cart.lines.length);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={header}
      footer={
        cart && !empty ? (
          <Button
            label={t('tienda.pay', { amount: euros(cart.totalCents) })}
            block
            onPress={ready ? confirm : undefined}
          />
        ) : undefined
      }
    >
      {empty ? (
        <EmptyState
          icon="carrito"
          title={t('tienda.emptyCart')}
          text={t('tienda.emptyCartText')}
          action={
            <Button
              label={t('tienda.seeProducts')}
              variant="secondary"
              onPress={() => router.dismissTo('/tienda')}
            />
          }
        />
      ) : null}
      {cart && !empty ? (
        <>
          {cart.changed ? <Text tone="danger">{t('tienda.cartChanged')}</Text> : null}
          {cart.groups.map((group) => (
            <ShopLines key={group.shop.id} {...group} />
          ))}
          <ListSection title={t('tienda.shipTo')}>
            <View style={{ gap: space[3] }}>
              <TextField
                label={t('tienda.recipient')}
                value={recipient}
                onChangeText={(text) => setShipping({ recipient: text })}
                maxLength={80}
                autoComplete="name"
              />
              <TextField
                label={t('tienda.address')}
                help={t('tienda.addressHelp')}
                value={address}
                onChangeText={(text) => setShipping({ address: text })}
                maxLength={SHIPPING_ADDRESS_MAX}
                autoComplete="street-address"
              />
            </View>
          </ListSection>
          <View>
            <KeyValue label={t('tienda.subtotal')} value={euros(cart.subtotalCents)} />
            <KeyValue label={t('tienda.shipping')} value={euros(cart.shippingCents)} />
            <KeyValue label={t('tienda.total')} value={euros(cart.totalCents)} last strong />
          </View>
          {ready ? null : <Text tone="inkMuted">{t('tienda.addressNeeded')}</Text>}
          <PaymentSheet
            visible={confirming}
            title={t('tienda.confirm')}
            amount={euros(cart.totalCents)}
            details={[
              {
                label: t('tienda.shops', { count: cart.groups.length }),
                value: cart.groups.map((group) => group.shop.name).join(', '),
              },
              { label: t('tienda.payment'), value: t('tienda.wallet') },
              { label: t('tienda.address'), value: `${purchase.recipient}, ${purchase.address}` },
              { label: t('tienda.returns'), value: t('tienda.returnsShort') },
            ]}
            {...payButton}
            cancelLabel={t('common.cancel')}
            note={t('tienda.payNote')}
          />
        </>
      ) : null}
    </Screen>
  );
}
