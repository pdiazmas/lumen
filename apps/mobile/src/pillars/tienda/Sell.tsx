import {
  AD_COMMISSION_PERCENT,
  SHOP_COMMISSION_PERCENT,
  type OwnProduct,
  type SellerNeed,
  type SellerPanel,
  type Shop,
} from '@lumen/contracts';
import { Button, EmptyState, ListItem, SecurityAlert, StatusText, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { byCard, visitProvider } from '@/purchases/cardPage';
import { useEuros } from '@/purchases/useEuros';
import { ACCOUNT_AND_BACK } from '@/purchases/usePayButton';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { canShareToSocial, openVenueAds } from '@/shell/shareToSocial';
import { StatGrid } from '@/shell/StatGrid';
import { useIntlLocale } from '@/shell/useIntlLocale';
import { sellerApi } from './api';
import { ProductRow } from './ProductRow';
import { SaleRows } from './SaleRows';
import { RowSkeleton } from './skeletons';
import { ReturnAddressSheet } from './TextSheet';
import { openProduct } from './texts';
import { useSaleSheet } from './useSaleSheet';

/** Algo por arreglar, con el botón que lleva a hacerlo. */
function Todo({
  title,
  text,
  go,
  onGo,
  busy,
  error,
}: {
  title: string;
  text: string;
  go: string;
  onGo: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  return (
    <View style={{ gap: space[3] }}>
      <SecurityAlert tone="info" title={title} text={text} />
      <Button label={go} variant="secondary" block loading={busy} onPress={onGo} />
      {error ? <StatusText tone="danger" message={error} /> : null}
    </View>
  );
}

/** Sin Banco, quien vende dice en la página del proveedor quién es y en qué cuenta cobra (D-297). */
function MissingPayouts({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const path = usePathname();
  const { run, busy, error } = useAction(
    async () => {
      await visitProvider(path, sellerApi.setUpPayouts);
      await onChanged();
    },
    { ACCOUNT_NOT_FOUND: 'tienda.sell.needs.cobroEmail' },
  );
  return (
    <Todo
      title={t('tienda.sell.needs.cobro')}
      text={t('tienda.sell.needs.cobroText')}
      go={t('tienda.sell.needs.cobroGo')}
      onGo={() => void run()}
      busy={busy}
      error={error}
    />
  );
}

/** Lo que falta para poder vender. */
function Missing({ need, onChanged }: { need: SellerNeed; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  if (need === 'cuenta' && byCard()) return <MissingPayouts onChanged={onChanged} />;
  return (
    <Todo
      title={t(`tienda.sell.needs.${need}`)}
      text={t(`tienda.sell.needs.${need}Text`)}
      go={t(`tienda.sell.needs.${need}Go`)}
      onGo={() =>
        router.push(
          need === 'identidad'
            ? { pathname: '/verificacion', params: { volver: '/tienda/vender' } }
            : ACCOUNT_AND_BACK,
        )
      }
    />
  );
}

/** Antes de abrir la tienda: qué se puede hacer y cuánto se queda LUMEN, dicho claro. */
function NoShop({ need, onChanged }: { need: SellerNeed | null; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const start = t('tienda.sell.startText', { percent: SHOP_COMMISSION_PERCENT });
  return (
    <>
      <EmptyState
        icon="tienda"
        title={t('tienda.sell.start')}
        text={need ? `${start} ${t('tienda.sell.steps')}` : start}
        action={
          need ? undefined : (
            <Button
              label={t('tienda.sell.open')}
              onPress={() => router.push('/tienda/mi-tienda')}
            />
          )
        }
      />
      {need ? <Missing need={need} onChanged={onChanged} /> : null}
    </>
  );
}

/** De la dirección de devoluciones: se pide aquí mismo, también si ya no se puede vender. */
function MissingAddress({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const [writing, setWriting] = useState(false);
  const [address, setAddress] = useState('');
  return (
    <>
      <Todo
        title={t('tienda.sell.addAddress')}
        text={t('tienda.sell.addAddressText')}
        go={t('tienda.sell.addAddressGo')}
        onGo={() => setWriting(true)}
      />
      {writing ? (
        <ReturnAddressSheet
          value={address}
          onChange={setAddress}
          onSend={async (typed) => {
            await sellerApi.saveReturnAddress(typed);
            setWriting(false);
            await onChanged();
          }}
          onClose={() => setWriting(false)}
        />
      ) : null}
    </>
  );
}

/** Recién publicado (TIE-08): se dice y se ofrece lo siguiente. */
function Published({ id, shop }: { id: string; shop: Shop }) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space[2] }}>
      <StatusText tone="ink" message={t('tienda.sell.published')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button
          label={t('tienda.sell.seeIt')}
          variant="secondary"
          small
          onPress={() => openProduct(id)}
        />
        {canShareToSocial() ? (
          <Button
            label={t('tienda.sell.advertise')}
            variant="secondary"
            small
            onPress={() => openVenueAds(shop.id, shop.name, 'tienda', id)}
          />
        ) : null}
      </View>
    </View>
  );
}

/** Los que se pintan de una vez: una tienda puede tener 200, cada uno con su foto. */
const PRODUCTS_SHOWN = 20;

function Products({ products }: { products: OwnProduct[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const whole = new Intl.NumberFormat(useIntlLocale());
  const [shown, setShown] = useState(PRODUCTS_SHOWN);
  const visible = products.slice(0, shown);
  return (
    <ListSection title={t('tienda.products')}>
      {visible.map((product, i) => {
        const stock = product.variants.reduce((sum, option) => sum + option.stock, 0);
        return (
          <ProductRow
            key={product.id}
            photoId={product.photoIds[0]!}
            title={product.name}
            subtitle={
              product.removed
                ? t('tienda.sell.removed')
                : [
                    euros(product.priceCents),
                    !product.active
                      ? t('tienda.sell.paused')
                      : stock
                        ? t('tienda.sell.stock', { amount: whole.format(stock) })
                        : t('tienda.soldOut'),
                    t('tienda.sold', { count: product.sold, amount: whole.format(product.sold) }),
                  ].join(' · ')
            }
            last={i === visible.length - 1}
            onPress={
              product.removed
                ? undefined
                : () => router.push({ pathname: '/tienda/editar/[id]', params: { id: product.id } })
            }
          />
        );
      })}
      {products.length ? null : <Text tone="inkMuted">{t('tienda.sell.noProducts')}</Text>}
      {products.length > shown ? (
        <Button
          label={t('tienda.sell.moreProducts')}
          variant="ghost"
          onPress={() => setShown(shown + PRODUCTS_SHOWN)}
        />
      ) : null}
    </ListSection>
  );
}

function Panel({
  panel,
  shop,
  sale: { open, note, sheet },
  onChanged,
}: {
  panel: SellerPanel;
  shop: Shop;
  sale: ReturnType<typeof useSaleSheet>;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { publicado } = useLocalSearchParams<{ publicado?: string }>();
  // Mientras siga a la venta: si se apaga justo después, deja de ser verdad.
  const published = panel.products.find(({ id, active }) => id === publicado && active);
  // Primero lo que vence antes: si no se atiende, se cancela o se devuelve solo.
  const pending = panel.orders
    .filter((order) => order.waiting)
    .sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''));
  return (
    <>
      {note}
      {published ? <Published id={published.id} shop={shop} /> : null}
      {panel.shopRemoved ? (
        <Todo
          title={t('tienda.sell.shopRemoved')}
          text={t('tienda.sell.shopRemovedText')}
          go={t('tienda.sell.seeDecision')}
          onGo={() => router.push('/seguridad/denuncias')}
        />
      ) : shop.paused ? (
        <SecurityAlert
          tone="info"
          title={t('tienda.sell.pausedShop')}
          text={t('tienda.sell.pausedShopText')}
        />
      ) : null}
      {panel.needs ? <Missing need={panel.needs} onChanged={onChanged} /> : null}
      {panel.returnAddress ? null : <MissingAddress onChanged={onChanged} />}
      <StatGrid
        stats={[
          { label: t('tienda.sell.pending'), value: String(panel.pending) },
          { label: t('tienda.sell.toCollect'), value: euros(panel.toCollectCents) },
          { label: t('tienda.sell.collected'), value: euros(panel.collectedCents) },
        ]}
      />
      <SaleRows title={t('tienda.sell.pending')} orders={pending} onOpen={open} />
      {panel.pending > pending.length ? (
        <Button
          label={t('tienda.sell.allPending', { count: panel.pending })}
          variant="secondary"
          block
          onPress={() => router.push({ pathname: '/tienda/ventas', params: { pendientes: '1' } })}
        />
      ) : null}
      <View>
        <ListItem
          icon="tienda"
          title={shop.name}
          subtitle={t('tienda.sell.edit')}
          chevron
          onPress={() => router.push('/tienda/mi-tienda')}
        />
        {canShareToSocial() && panel.products.length ? (
          <ListItem
            icon="video"
            title={t('tienda.sell.ads')}
            subtitle={t('tienda.sell.adsText', { percent: AD_COMMISSION_PERCENT })}
            chevron
            onPress={() => openVenueAds(shop.id, shop.name, 'tienda')}
          />
        ) : null}
        <ListItem
          icon="ver"
          title={t('tienda.sell.preview')}
          chevron
          last
          onPress={() => router.push({ pathname: '/tienda/tiendas/[id]', params: { id: shop.id } })}
        />
      </View>
      <Products products={panel.products} />
      <SaleRows
        title={t('tienda.sell.others')}
        orders={panel.orders.filter((order) => !order.waiting)}
        onOpen={open}
      />
      {panel.orders.length ? (
        <Button
          label={t('tienda.sell.allSales')}
          variant="secondary"
          block
          onPress={() => router.push('/tienda/ventas')}
        />
      ) : null}
      <SecurityAlert
        tone="info"
        title={t('tienda.sell.howPaid')}
        text={t('tienda.sell.howPaidText', {
          percent: SHOP_COMMISSION_PERCENT,
          ads: AD_COMMISSION_PERCENT,
        })}
      />
      {sheet}
    </>
  );
}

/** Vender (TIE-07 a TIE-10): pedidos por enviar, lo que se va a cobrar y los productos propios. */
export default function Sell() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(sellerApi.panel);
  const sale = useSaleSheet(reload);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      resetKey={sale.stepKey}
      header={<ScreenHeader title={t('tienda.sell.title')} leading={<BackButton />} />}
      footer={
        data?.shop && !data.needs ? (
          <Button
            label={t('tienda.sell.add')}
            icon="anadir"
            block
            onPress={() =>
              router.push({ pathname: '/tienda/editar/[id]', params: { id: 'nuevo' } })
            }
          />
        ) : undefined
      }
    >
      {data?.shop ? <Panel panel={data} shop={data.shop} sale={sale} onChanged={reload} /> : null}
      {data && !data.shop ? <NoShop need={data.needs} onChanged={reload} /> : null}
      {data || failed ? null : <RowSkeleton rows={4} />}
    </Screen>
  );
}
