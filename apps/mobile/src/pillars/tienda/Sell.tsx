import {
  AD_COMMISSION_PERCENT,
  SHOP_COMMISSION_PERCENT,
  type OwnProduct,
  type SellerNeed,
  type SellerPanel,
} from '@lumen/contracts';
import { Button, EmptyState, ListItem, SecurityAlert, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { canShareToSocial, openVenueAds } from '@/shell/shareToSocial';
import { StatGrid } from '@/shell/StatGrid';
import { sellerApi } from './api';
import { ProductRow } from './ProductRow';
import { SaleRows } from './SaleRows';
import { RowSkeleton } from './skeletons';
import { useSaleSheet } from './useSaleSheet';

/** Algo por arreglar, con el botón que lleva a hacerlo. */
function Todo({
  title,
  text,
  go,
  href,
}: {
  title: string;
  text: string;
  go: string;
  href: '/verificacion' | '/banco' | '/tienda/mi-tienda';
}) {
  return (
    <View style={{ gap: space[3] }}>
      <SecurityAlert tone="info" title={title} text={text} />
      <Button label={go} variant="secondary" block onPress={() => router.push(href)} />
    </View>
  );
}

/** Lo que falta para poder vender. */
function Missing({ need }: { need: SellerNeed }) {
  const { t } = useTranslation();
  return (
    <Todo
      title={t(`tienda.sell.needs.${need}`)}
      text={t(`tienda.sell.needs.${need}Text`)}
      go={t(`tienda.sell.needs.${need}Go`)}
      href={need === 'identidad' ? '/verificacion' : '/banco'}
    />
  );
}

/** Antes de abrir la tienda: qué se puede hacer y cuánto se queda LUMEN, dicho claro. */
function NoShop({ need }: { need: SellerNeed | null }) {
  const { t } = useTranslation();
  if (need) return <Missing need={need} />;
  return (
    <EmptyState
      icon="tienda"
      title={t('tienda.sell.start')}
      text={t('tienda.sell.startText', { percent: SHOP_COMMISSION_PERCENT })}
      action={
        <Button label={t('tienda.sell.open')} onPress={() => router.push('/tienda/mi-tienda')} />
      }
    />
  );
}

function Products({ products }: { products: OwnProduct[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  return (
    <ListSection title={t('tienda.products')}>
      {products.map((product, i) => {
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
                        ? t('tienda.sell.stock', { count: stock })
                        : t('tienda.soldOut'),
                    t('tienda.sold', { count: product.sold, amount: product.sold }),
                  ].join(' · ')
            }
            last={i === products.length - 1}
            onPress={
              product.removed
                ? undefined
                : () => router.push({ pathname: '/tienda/editar/[id]', params: { id: product.id } })
            }
          />
        );
      })}
      {products.length ? null : <Text tone="inkMuted">{t('tienda.sell.noProducts')}</Text>}
    </ListSection>
  );
}

function Panel({
  panel,
  shop,
  onChanged,
}: {
  panel: SellerPanel;
  shop: NonNullable<SellerPanel['shop']>;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { open, note, sheet } = useSaleSheet(onChanged);
  // Primero lo que vence antes: si no se atiende, se cancela o se devuelve solo.
  const pending = panel.orders
    .filter((order) => order.waiting)
    .sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''));
  return (
    <>
      {note}
      {panel.needs ? <Missing need={panel.needs} /> : null}
      {panel.returnAddress ? null : (
        <Todo
          title={t('tienda.sell.addAddress')}
          text={t('tienda.sell.addAddressText')}
          go={t('tienda.sell.addAddressGo')}
          href="/tienda/mi-tienda"
        />
      )}
      <StatGrid
        stats={[
          { label: t('tienda.sell.pending'), value: String(panel.pending) },
          { label: t('tienda.sell.toCollect'), value: euros(panel.toCollectCents) },
          { label: t('tienda.sell.collected'), value: euros(panel.collectedCents) },
        ]}
      />
      <SaleRows title={t('tienda.sell.pending')} orders={pending} onOpen={open} />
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
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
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
      {data?.shop ? <Panel panel={data} shop={data.shop} onChanged={reload} /> : null}
      {data && !data.shop ? <NoShop need={data.needs} /> : null}
      {data || failed ? null : <RowSkeleton rows={4} />}
    </Screen>
  );
}
