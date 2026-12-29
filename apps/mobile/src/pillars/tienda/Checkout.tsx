import {
  MONEY_MAX_CENTS,
  PURCHASE_QUANTITY_MAX,
  type CartItem,
  type CartItems,
} from '@lumen/contracts';
import { Button, KeyValue, ListItem, PaymentSheet, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { View, type TextInput } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { AlreadyPlaced } from '@/purchases/AlreadyPlaced';
import { byCard, visitProvider } from '@/purchases/cardPage';
import { PAYMENT_ERRORS } from '@/purchases/errors';
import { useBalance } from '@/purchases/useBalance';
import { useEuros } from '@/purchases/useEuros';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { ACCOUNT_AND_BACK, usePayButton } from '@/purchases/usePayButton';
import { BackButton } from '@/shell/BackButton';
import { haptic } from '@/shell/haptics';
import { ListSection } from '@/shell/ListSection';
import { QuantityStepper } from '@/shell/QuantityStepper';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SoldBy } from '@/shell/SoldBy';
import { tiendaApi } from './api';
import {
  dropBought,
  keepingShipping,
  priceShopCart,
  setShipping,
  useShopCart,
  type CartGroup,
  type CartLine,
  type PricedCart,
  type Shipping,
} from './cartStore';
import { ProductRow } from './ProductRow';
import { CITY_MAX, STREET_MAX, addressText, parseAddress, shippingErrors } from './shipping';
import { openProduct, optionTitle, useShippingText } from './texts';

const loadOrders = () => tiendaApi.orders();
const NOTHING: CartItems = { items: [] };
const PAY_ERRORS = { ...PAYMENT_ERRORS, CONFLICT: 'tienda.cartOutdated' };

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

const seeOrders = ([first, second]: string[]) =>
  router.replace(
    first && !second
      ? { pathname: '/tienda/pedido/[id]', params: { id: first, hecha: '1' } }
      : { pathname: '/tienda/pedidos', params: { hecha: '1' } },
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
          // Lo que cuesta, primero y sin cortar aunque la pantalla sea estrecha.
          fullText
          subtitle={[
            line.quantity > 1
              ? `${euros(line.priceCents)} × ${line.quantity}`
              : euros(line.priceCents),
            line.wasCents && t('tienda.wasPrice', { amount: euros(line.wasCents) }),
            line.variantName,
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
      <SoldBy id={shop.id} load={tiendaApi.seller} />
    </ListSection>
  );
}

/** Lo que estaba en el carrito y ahora no se puede comprar: se ve qué es y se quita. */
function Unavailable({
  soldOut,
  gone,
  onQuantity,
}: Pick<PricedCart, 'soldOut' | 'gone'> & {
  /** Sin él no hay carrito del que quitarlo. */
  onQuantity?: (variantId: string, quantity: number) => void;
}) {
  const { t } = useTranslation();
  if (!soldOut.length && !gone.length) return null;
  const remove = (spoken: string, ids: string[]) =>
    onQuantity ? (
      <Button
        label={t('tienda.remove')}
        accessibilityLabel={spoken}
        variant="ghost"
        small
        onPress={() => ids.forEach((id) => onQuantity(id, 0))}
      />
    ) : null;
  return (
    <ListSection title={t('tienda.unavailable')}>
      {soldOut.map((item: CartItem) => (
        <ProductRow
          key={item.variantId}
          photoId={item.photoId}
          title={optionTitle(item.productName, item.variantName)}
          subtitle={t(item.shop.paused ? 'tienda.onHoliday' : 'tienda.soldOut')}
          trailingControl
          trailing={remove(
            t('tienda.removeName', { name: optionTitle(item.productName, item.variantName) }),
            [item.variantId],
          )}
          last
        />
      ))}
      {gone.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text tone="inkMuted" style={{ flex: 1 }}>
            {t('tienda.goneCount', { count: gone.length })}
          </Text>
          {remove(t('tienda.removeGone'), gone)}
        </View>
      ) : null}
    </ListSection>
  );
}

type Fields = Partial<Record<keyof Shipping, ComponentRef<typeof TextInput> | null>>;

function ShippingForm({
  showErrors,
  fields,
}: {
  showErrors: boolean;
  /** Los campos, para llevar al primero que esté mal. */
  fields: RefObject<Fields>;
}) {
  const { t } = useTranslation();
  const shipping = useShopCart((cart) => cart.shipping);
  const errors = showErrors ? shippingErrors(shipping) : {};
  const error = (field: keyof Shipping) =>
    errors[field] ? t(`tienda.missing.${field}`) : undefined;
  const keep = (field: keyof Shipping) => (input: ComponentRef<typeof TextInput> | null) => {
    fields.current[field] = input;
  };
  // La del último pedido ya está completa: se enseña en una fila hasta que se quiera cambiar. Con un
  // campo ya tocado, el formulario no desaparece aunque esa dirección llegue después.
  const [editing, setEditing] = useState<'asked' | 'touched' | null>(null);
  const touched = () => setEditing('touched');
  if (!editing && !Object.keys(shippingErrors(shipping)).length) {
    return (
      <ListSection title={t('tienda.shipTo')}>
        <ListItem
          icon="ubicacion"
          title={shipping.recipient.trim()}
          subtitle={addressText(shipping)}
          fullText
          last
          trailingControl
          trailing={
            <Button
              label={t('tienda.change')}
              accessibilityLabel={t('tienda.changeAddress')}
              variant="ghost"
              small
              onPress={() => setEditing('asked')}
            />
          }
        />
      </ListSection>
    );
  }
  return (
    <ListSection title={t('tienda.shipTo')}>
      <View style={{ gap: space[3] }}>
        <TextField
          label={t('tienda.recipient')}
          value={shipping.recipient}
          onChangeText={(recipient) => setShipping({ recipient })}
          onFocus={touched}
          autoFocus={editing === 'asked'}
          error={error('recipient')}
          ref={keep('recipient')}
          maxLength={80}
          autoComplete="name"
        />
        <TextField
          label={t('tienda.street')}
          help={t('tienda.streetHelp')}
          value={shipping.street}
          onChangeText={(street) => setShipping({ street })}
          onFocus={touched}
          error={error('street')}
          ref={keep('street')}
          maxLength={STREET_MAX}
          autoComplete="street-address"
        />
        <TextField
          label={t('tienda.postcode')}
          value={shipping.postcode}
          onChangeText={(postcode) => setShipping({ postcode })}
          onFocus={touched}
          error={error('postcode')}
          ref={keep('postcode')}
          keyboardType="number-pad"
          maxLength={5}
          autoComplete="postal-code"
        />
        <TextField
          label={t('tienda.city')}
          value={shipping.city}
          onChangeText={(city) => setShipping({ city })}
          onFocus={touched}
          error={error('city')}
          ref={keep('city')}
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
  const balanceCents = useBalance();
  const fields = useRef<Fields>({});
  const path = usePathname();
  // De vuelta de la página de pago en el navegador, se sigue donde se estaba.
  const { vuelta } = useLocalSearchParams<{ vuelta?: string }>();
  const [confirming, setConfirming] = useState(!!vuelta);
  const [tried, setTried] = useState(false);
  const [placed, setPlaced] = useState<string[] | null>(null);
  const cart = data && priceShopCart(lines, data.items);
  const address = addressText(shipping);
  const [wrong] = Object.keys(shippingErrors(shipping)) as (keyof Shipping)[];
  const tooMuch = !!cart && cart.totalCents > MONEY_MAX_CENTS;
  const purchase = {
    lines: cart?.lines ?? [],
    recipient: shipping.recipient.trim(),
    address,
    expectedTotalCents: cart?.totalCents ?? 0,
  };
  // «Comprar» directo no gasta lo que ya hubiera en el carrito.
  const paid = (bought: Parameters<typeof dropBought>[0]) => {
    if (!min) dropBought(bought);
    setConfirming(false);
  };
  const pay = useMoneyAction(
    'tienda',
    async (body: typeof purchase, idempotencyKey) => {
      if (byCard()) {
        const amountCents = body.expectedTotalCents;
        await keepingShipping(() =>
          visitProvider(path, (back) => tiendaApi.openCard({ amountCents, idempotencyKey, back })),
        );
      }
      const { orders } = await tiendaApi.buy({ ...body, idempotencyKey });
      paid(body.lines);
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
        const orders = await Promise.all(orderIds.map(tiendaApi.order));
        paid(orders.flatMap((order) => order.items));
        setPlaced(orderIds);
        return true;
      },
    },
  );
  const confirm = () => {
    pay.reset();
    // Lo que se va a pagar es lo que hay: si se ajustó, el carrito se queda con esa cantidad.
    if (cart?.reduced) cart.lines.forEach((line) => onQuantity(line.variantId, line.quantity));
    setConfirming(true);
  };
  const review = () => {
    if (!wrong) return confirm();
    setTried(true);
    fields.current[wrong]?.focus();
  };
  const missingCents =
    cart && typeof balanceCents === 'number' ? cart.totalCents - balanceCents : undefined;
  const payButton = usePayButton(pay, {
    label: t('tienda.confirmPay'),
    missingCents,
    onPay: () => void pay.run(purchase),
    onClose: () => setConfirming(false),
  });
  const header = <ScreenHeader title={title} leading={<BackButton />} />;
  if (placed) {
    // La compra directa no tiene carrito al que volver.
    const onCart = !min && lines.length ? () => setPlaced(null) : undefined;
    return <AlreadyPlaced header={header} onSee={() => seeOrders(placed)} onCart={onCart} />;
  }
  const nothing = !lines.length || !!(cart && !cart.lines.length);
  const reviewed = cart?.groups.flatMap((group) => group.lines) ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={header}
      footer={
        cart && !nothing ? (
          <View style={{ gap: space[2] }}>
            {tooMuch || (tried && wrong) ? (
              <Text variant="bodySm" tone="danger" align="center">
                {tooMuch
                  ? t('tienda.tooMuch', { amount: euros(MONEY_MAX_CENTS) })
                  : t('tienda.addressNeeded')}
              </Text>
            ) : null}
            {missingCents !== undefined && missingCents > 0 ? (
              <Text variant="bodySm" tone="inkMuted" align="center">
                {t('tienda.balanceShort', { amount: euros(missingCents) })}
              </Text>
            ) : null}
            {balanceCents === null ? (
              <>
                <Text variant="bodySm" tone="inkMuted" align="center">
                  {t('tienda.needsAccount')}
                </Text>
                <Button
                  label={t('purchase.openAccount')}
                  block
                  onPress={() => router.push(ACCOUNT_AND_BACK)}
                />
              </>
            ) : (
              <Button
                label={t('tienda.pay', { amount: euros(cart.totalCents) })}
                block
                onPress={tooMuch ? undefined : review}
              />
            )}
          </View>
        ) : undefined
      }
    >
      {cart ? (
        <Unavailable
          soldOut={cart.soldOut}
          gone={min ? [] : cart.gone}
          onQuantity={min ? undefined : onQuantity}
        />
      ) : null}
      {nothing && !cart?.soldOut.length && (min || !cart?.gone.length) ? empty : null}
      {cart && !nothing ? (
        <>
          {cart.reduced ? <Text tone="danger">{t('tienda.cartReduced')}</Text> : null}
          {cart.groups.map((group) => (
            <ShopLines key={group.shop.id} group={group} min={min} onQuantity={onQuantity} />
          ))}
          <ShippingForm showErrors={tried} fields={fields} />
          <View>
            <KeyValue label={t('tienda.subtotal')} value={euros(cart.subtotalCents)} />
            <KeyValue label={t('tienda.shipping')} value={euros(cart.shippingCents)} />
            <KeyValue label={t('tienda.total')} value={euros(cart.totalCents)} last strong />
          </View>
          <Text variant="bodySm" tone="inkMuted">
            {t('tienda.taxesIncluded')}
          </Text>
          <PaymentSheet
            visible={confirming && !wrong}
            title={t('tienda.confirm')}
            amount={euros(cart.totalCents)}
            details={[
              // Lo que más caro sale equivocar, a la vista sin bajar.
              { label: t('tienda.address'), value: `${shipping.recipient.trim()}, ${address}` },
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
              {
                label: t('tienda.payment'),
                value: byCard()
                  ? t('tienda.card')
                  : [t('tienda.wallet'), typeof balanceCents === 'number' && euros(balanceCents)]
                      .filter(Boolean)
                      .join(' · '),
              },
              { label: t('tienda.returns'), value: t('tienda.returnsShort') },
            ]}
            {...payButton}
            cancelLabel={t('common.cancel')}
            note={t(byCard() ? 'tienda.cardNote' : 'tienda.payNote')}
          />
        </>
      ) : null}
    </Screen>
  );
}
