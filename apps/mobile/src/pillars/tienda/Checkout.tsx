import {
  MONEY_MAX_CENTS,
  PURCHASE_QUANTITY_MAX,
  type CartItem,
  type CartItems,
  type ShopOrder,
} from '@lumen/contracts';
import { Button, KeyValue, PaymentSheet, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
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
  dropBought,
  forgetPayment,
  linesOf,
  paymentKey,
  priceShopCart,
  setShipping,
  useShopCart,
  type CartGroup,
  type CartLine,
  type PricedCart,
} from './cartStore';
import { ProductRow } from './ProductRow';
import { CITY_MAX, STREET_MAX, addressText, parseAddress, shippingErrors } from './shipping';
import { openProduct, optionTitle, useShippingText } from './texts';

const loadOrders = () => tiendaApi.orders();
const NOTHING: CartItems = { items: [] };
/** Fallos al pagar que tienen una salida concreta: qué se dice y a dónde se va a arreglarlo. */
const PAY_ERRORS: Partial<
  Record<ApiError['code'], { text: string; action?: { label: string; href: Href } }>
> = {
  CONFLICT: { text: 'tienda.cartOutdated' },
  NETWORK: { text: 'tienda.payUnknown' },
  INSUFFICIENT_FUNDS: {
    text: 'banco.noFunds',
    action: { label: 'tienda.topUp', href: '/banco/recargar' },
  },
  NOT_FOUND: {
    text: 'tienda.needsAccount',
    action: { label: 'tienda.openAccount', href: '/banco' },
  },
  FORBIDDEN: {
    text: 'tienda.needsVerified',
    action: { label: 'tienda.verify', href: '/verificacion' },
  },
};
/** Con estos fallos no se sabe si se ha cobrado: el siguiente intento lleva la misma clave. */
const UNSURE: ApiError['code'][] = ['NETWORK', 'INTERNAL'];

/** Precios y existencias de ahora; se vuelven a pedir si cambia qué hay, no cuántos. */
function useFreshCart(lines: CartLine[]) {
  const ids = lines.map((line) => line.variantId).join();
  return useFocusedResource(
    useCallback(async () => (ids ? tiendaApi.cart(ids.split(',')) : NOTHING), [ids]),
  );
}

/** Sin nombre ni dirección escritos, propone los del último pedido. */
function useLastShipping() {
  const { data } = useFocusedResource(loadOrders);
  const last = data?.orders.find((order) => order.address);
  const recipient = last?.recipient;
  const address = last?.address;
  useEffect(() => {
    const { shipping } = useShopCart.getState();
    if (address && !Object.values(shipping).some(Boolean)) {
      setShipping({ recipient, ...parseAddress(address) });
    }
  }, [recipient, address]);
}

/** Una compra que quedó sin respuesta: si al final se hizo, se dice y no se vuelve a pagar. */
function useLostPurchase() {
  const [found, setFound] = useState<ShopOrder[]>([]);
  const pending = useShopCart((cart) => cart.pending);
  const [checking] = useState(pending);
  useEffect(() => {
    if (!checking) return;
    tiendaApi.purchased(checking.key).then(
      ({ orders }) => {
        dropBought(linesOf(checking));
        forgetPayment();
        setFound(orders);
      },
      () => undefined,
    );
  }, [checking]);
  return found;
}

const openOrders = (orders: ShopOrder[]) =>
  router.replace(
    orders.length === 1
      ? { pathname: '/tienda/pedido/[id]', params: { id: orders[0]!.id } }
      : '/tienda/pedidos',
  );

/** Lo de una tienda, con su envío: sale como un pedido aparte. */
function ShopLines({
  group: { shop, lines },
  min,
  onQuantity,
}: {
  group: CartGroup;
  min: number;
  onQuantity: (variantId: string, quantity: number) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const shipping = useShippingText();
  return (
    <ListSection title={shop.name}>
      {lines.map((line) => (
        <ProductRow
          key={line.variantId}
          photoId={line.photoId}
          title={line.productName}
          subtitle={[
            line.variantName,
            line.quantity > 1
              ? `${euros(line.priceCents)} × ${line.quantity}`
              : euros(line.priceCents),
            line.wasCents && t('tienda.wasPrice', { amount: euros(line.wasCents) }),
          ]
            .filter(Boolean)
            .join(' · ')}
          onPress={() => openProduct(line.productId)}
          trailingControl
          trailing={
            <QuantityStepper
              name={optionTitle(line.productName, line.variantName)}
              value={line.quantity}
              min={min}
              max={Math.min(line.stock, PURCHASE_QUANTITY_MAX)}
              onChange={(quantity) => onQuantity(line.variantId, quantity)}
            />
          }
          last
        />
      ))}
      <Text variant="bodySm" tone="inkMuted">
        {`${shipping(shop.shippingCents)} · ${t('tienda.dispatch', { count: shop.dispatchDays })}`}
      </Text>
    </ListSection>
  );
}

/** Lo que estaba en el carrito y ahora no se puede comprar: se ve qué es y se quita. */
function Unavailable({
  soldOut,
  gone,
  onQuantity,
}: Pick<PricedCart, 'soldOut' | 'gone'> & {
  onQuantity: (variantId: string, quantity: number) => void;
}) {
  const { t } = useTranslation();
  if (!soldOut.length && !gone.length) return null;
  const remove = (ids: string[]) => (
    <Button
      label={t('tienda.remove')}
      variant="ghost"
      small
      onPress={() => ids.forEach((id) => onQuantity(id, 0))}
    />
  );
  return (
    <ListSection title={t('tienda.unavailable')}>
      {soldOut.map((item: CartItem) => (
        <ProductRow
          key={item.variantId}
          photoId={item.photoId}
          title={optionTitle(item.productName, item.variantName)}
          subtitle={t('tienda.soldOut')}
          trailingControl
          trailing={remove([item.variantId])}
          last
        />
      ))}
      {gone.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text tone="inkMuted" style={{ flex: 1 }}>
            {t('tienda.goneCount', { count: gone.length })}
          </Text>
          {remove(gone)}
        </View>
      ) : null}
    </ListSection>
  );
}

function ShippingForm({ showErrors }: { showErrors: boolean }) {
  const { t } = useTranslation();
  const shipping = useShopCart((cart) => cart.shipping);
  const errors = showErrors ? shippingErrors(shipping) : {};
  const error = (field: keyof typeof shipping) =>
    errors[field] ? t(`tienda.missing.${field}`) : undefined;
  return (
    <ListSection title={t('tienda.shipTo')}>
      <View style={{ gap: space[3] }}>
        <TextField
          label={t('tienda.recipient')}
          value={shipping.recipient}
          onChangeText={(recipient) => setShipping({ recipient })}
          error={error('recipient')}
          maxLength={80}
          autoComplete="name"
        />
        <TextField
          label={t('tienda.street')}
          help={t('tienda.streetHelp')}
          value={shipping.street}
          onChangeText={(street) => setShipping({ street })}
          error={error('street')}
          maxLength={STREET_MAX}
          autoComplete="street-address"
        />
        <TextField
          label={t('tienda.postcode')}
          value={shipping.postcode}
          onChangeText={(postcode) => setShipping({ postcode })}
          error={error('postcode')}
          keyboardType="number-pad"
          maxLength={5}
          autoComplete="postal-code"
        />
        <TextField
          label={t('tienda.city')}
          value={shipping.city}
          onChangeText={(city) => setShipping({ city })}
          error={error('city')}
          maxLength={CITY_MAX}
          autoComplete="postal-address-locality"
        />
      </View>
    </ListSection>
  );
}

/**
 * Pagar en la Tienda (TIE-03), el carrito entero o un solo producto. El servidor vuelve a calcular
 * el total y solo cobra si coincide con el que se ve.
 */
export function Checkout({
  title,
  lines,
  min = 0,
  onQuantity,
  empty,
}: {
  title: string;
  lines: CartLine[];
  /** La cantidad más baja que se puede dejar: 0 quita la línea. */
  min?: number;
  onQuantity: (variantId: string, quantity: number) => void;
  /** Lo que se ve cuando no hay nada que pagar. */
  empty: ReactNode;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const shipping = useShopCart((state) => state.shipping);
  const { data, failed, reload } = useFreshCart(lines);
  useLastShipping();
  const lost = useLostPurchase();
  const [confirming, setConfirming] = useState(false);
  const [tried, setTried] = useState(false);
  const cart = data && priceShopCart(lines, data.items);
  const address = addressText(shipping);
  const ready = !Object.keys(shippingErrors(shipping)).length;
  const tooMuch = !!cart && cart.totalCents > MONEY_MAX_CENTS;
  const pay = useAction(async () => {
    const { lines: bought, totalCents } = cart!;
    try {
      const { orders } = await tiendaApi.buy({
        lines: bought,
        recipient: shipping.recipient.trim(),
        address,
        expectedTotalCents: totalCents,
        idempotencyKey: await paymentKey(bought, totalCents),
      });
      forgetPayment();
      dropBought(bought);
      setConfirming(false);
      haptic.success();
      openOrders(orders);
    } catch (error) {
      if (!(error instanceof ApiError && UNSURE.includes(error.code))) forgetPayment();
      // Han cambiado el precio o las existencias: se mira otra vez.
      if (error instanceof ApiError && error.code === 'CONFLICT') await reload();
      throw error;
    }
  });
  const failure = pay.errorCode ? PAY_ERRORS[pay.errorCode] : undefined;
  const nothing = !lines.length || !!(cart && !cart.lines.length);
  const reviewed = cart?.groups.flatMap((group) => group.lines) ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
      footer={
        cart && !nothing ? (
          <View style={{ gap: space[2] }}>
            {tooMuch || (tried && !ready) ? (
              <Text variant="bodySm" tone="danger" align="center">
                {tooMuch
                  ? t('tienda.tooMuch', { amount: euros(MONEY_MAX_CENTS) })
                  : t('tienda.addressNeeded')}
              </Text>
            ) : null}
            <Button
              label={t('tienda.pay', { amount: euros(cart.totalCents) })}
              block
              onPress={tooMuch ? undefined : () => (ready ? setConfirming(true) : setTried(true))}
            />
          </View>
        ) : undefined
      }
    >
      {lost.length ? (
        <SecurityAlert
          tone="info"
          title={t('tienda.lostTitle')}
          text={t('tienda.lostText')}
          actions={
            <Button
              label={t('tienda.seeOrder')}
              variant="secondary"
              small
              onPress={() => openOrders(lost)}
            />
          }
        />
      ) : null}
      {cart ? <Unavailable {...cart} onQuantity={onQuantity} /> : null}
      {nothing && !cart?.soldOut.length && !cart?.gone.length ? empty : null}
      {cart && !nothing ? (
        <>
          {cart.reduced ? <Text tone="danger">{t('tienda.cartReduced')}</Text> : null}
          {cart.groups.map((group) => (
            <ShopLines key={group.shop.id} group={group} min={min} onQuantity={onQuantity} />
          ))}
          <ShippingForm showErrors={tried} />
          <View>
            <KeyValue label={t('tienda.subtotal')} value={euros(cart.subtotalCents)} />
            <KeyValue label={t('tienda.shipping')} value={euros(cart.shippingCents)} />
            <KeyValue label={t('tienda.total')} value={euros(cart.totalCents)} last strong />
          </View>
          <Text variant="bodySm" tone="inkMuted">
            {t('tienda.taxesIncluded')}
          </Text>
          <PaymentSheet
            visible={confirming}
            title={t('tienda.confirm')}
            amount={euros(cart.totalCents)}
            details={[
              {
                label: t('tienda.subtotal'),
                value: reviewed
                  .map(
                    (line) =>
                      `${line.quantity} × ${optionTitle(line.productName, line.variantName)}`,
                  )
                  .join(', '),
              },
              {
                label: t('tienda.shops', { count: cart.groups.length }),
                value: cart.groups.map((group) => group.shop.name).join(', '),
              },
              { label: t('tienda.payment'), value: t('tienda.wallet') },
              { label: t('tienda.address'), value: `${shipping.recipient.trim()}, ${address}` },
              { label: t('tienda.returns'), value: t('tienda.returnsShort') },
            ]}
            confirmLabel={t('tienda.confirmPay')}
            cancelLabel={t('common.cancel')}
            onConfirm={() => void pay.run()}
            onClose={() => setConfirming(false)}
            loading={pay.busy}
            error={failure ? t(failure.text) : pay.error}
            errorAction={
              failure?.action && {
                label: t(failure.action.label),
                onPress: () => {
                  setConfirming(false);
                  router.push(failure.action!.href);
                },
              }
            }
            note={t('tienda.payNote')}
          />
        </>
      ) : null}
    </Screen>
  );
}
