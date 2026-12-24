import {
  PURCHASE_QUANTITY_MAX,
  SHIPPING_ADDRESS_MAX,
  type CartItems,
  type PurchaseLine,
} from '@lumen/contracts';
import { Button, EmptyState, KeyValue, PaymentSheet, Text, TextField, space } from '@lumen/ui';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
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
/** Fallos al pagar que tienen una salida concreta; el resto usa el texto general. */
const PAY_ERRORS: Record<string, string> = {
  CONFLICT: 'tienda.cartOutdated',
  NOT_FOUND: 'tienda.needsAccount',
};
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
  // Una clave por compra: repetir lo mismo tras un fallo de red no cobra dos veces.
  const key = useRef({ body: '', value: '' });
  const cart = data && priceShopCart(lines, data.items);
  const purchase = {
    lines: cart?.lines ?? [],
    recipient: recipient.trim(),
    address: address.trim(),
    expectedTotalCents: cart?.totalCents ?? 0,
  };
  const ready =
    purchase.recipient.length >= RECIPIENT_MIN && purchase.address.length >= ADDRESS_MIN;
  const pay = useAction(async () => {
    const body = JSON.stringify(purchase);
    if (key.current.body !== body) key.current = { body, value: randomUUID() };
    try {
      const { orders } = await tiendaApi.buy({ ...purchase, idempotencyKey: key.current.value });
      setConfirming(false);
      emptyShopCart();
      haptic.success();
      const [first, second] = orders;
      router.replace(
        first && !second
          ? { pathname: '/tienda/pedido/[id]', params: { id: first.id } }
          : '/tienda/pedidos',
      );
    } catch (error) {
      // Precio, existencias o una compra ya anulada: se mira otra vez y se empieza de nuevo.
      if (error instanceof ApiError && error.code === 'CONFLICT') {
        key.current = { body: '', value: '' };
        await reload();
      }
      throw error;
    }
  });
  const empty = !lines.length || (cart && !cart.lines.length);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('tienda.cart')} leading={<BackButton />} />}
      footer={
        cart && !empty ? (
          <Button
            label={t('tienda.pay', { amount: euros(cart.totalCents) })}
            block
            onPress={ready ? () => setConfirming(true) : undefined}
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
            confirmLabel={t('tienda.confirmPay')}
            cancelLabel={t('common.cancel')}
            onConfirm={() => void pay.run()}
            onClose={() => setConfirming(false)}
            loading={pay.busy}
            error={
              pay.errorCode && PAY_ERRORS[pay.errorCode] ? t(PAY_ERRORS[pay.errorCode]!) : pay.error
            }
            note={t('tienda.payNote')}
          />
        </>
      ) : null}
    </Screen>
  );
}
