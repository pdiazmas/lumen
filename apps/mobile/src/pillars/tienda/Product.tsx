import type { Product as ProductData } from '@lumen/contracts';
import { Button, EmptyState, ListItem, StatusText, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { tiendaApi } from './api';
import { BuyBar } from './BuyBar';
import { PhotoPager } from './PhotoPager';
import { ProductActions } from './ProductActions';
import { ReportSheet } from './ReportSheet';
import { Reviews } from './Reviews';
import { ProductSkeleton } from './skeletons';
import { useProductFacts, useShippingText } from './texts';
import { useChosenVariant } from './useChosenVariant';

/** Lo que cuesta, cómo se llama y qué dice la gente. */
function Heading({ product }: { product: ProductData }) {
  const euros = useEuros();
  const facts = useProductFacts()(product);
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="titleMd" accessibilityRole="header">
        {product.name}
      </Text>
      <Text variant="displayXl">{euros(product.priceCents)}</Text>
      {facts.seen ? (
        <Text variant="bodySm" tone="inkMuted" accessibilityLabel={facts.spoken}>
          {facts.seen}
        </Text>
      ) : null}
    </View>
  );
}

/** Quién lo vende, cuánto tarda y cómo se devuelve. */
function Terms({ shop }: { shop: ProductData['shop'] }) {
  const { t } = useTranslation();
  const shipping = useShippingText();
  return (
    <View>
      <ListItem
        icon="tienda"
        title={shop.name}
        subtitle={t('tienda.seeShop')}
        chevron
        onPress={() => router.push({ pathname: '/tienda/tiendas/[id]', params: { id: shop.id } })}
      />
      <ListItem
        icon="carrito"
        title={shipping(shop.shippingCents)}
        subtitle={t('tienda.dispatch', { count: shop.dispatchDays })}
      />
      <ListItem
        icon="confirmar"
        title={t('tienda.returns')}
        subtitle={t('tienda.returnsText')}
        last
      />
    </View>
  );
}

/** Ficha de un producto (TIE-02): fotos, precio, opciones, envío, opiniones y comprar. */
export default function Product() {
  const { t } = useTranslation();
  const { id, opinar } = useLocalSearchParams<{ id: string; opinar?: string }>();
  const {
    data: product,
    failed,
    missing,
    reload,
  } = useFocusedResource(useCallback(() => tiendaApi.product(id), [id]));
  const choice = useChosenVariant(product);
  const [reporting, setReporting] = useState(false);
  const save = useAction(async (saved: boolean) => {
    await tiendaApi.setSaved(id, saved);
    await reload();
  });
  if (missing) return <Gone />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !product}
      resetKey={id}
      header={
        <ScreenHeader
          title=""
          leading={<BackButton />}
          actions={product ? <ProductActions product={product} save={save} /> : undefined}
        />
      }
      footer={product ? <BuyBar key={id} product={product} choice={choice} /> : undefined}
    >
      {product ? (
        <>
          <PhotoPager photoIds={product.photoIds} name={product.name} />
          <Heading product={product} />
          <StatusText message={save.error} />
          {choice.picker}
          {product.description ? <Text>{product.description}</Text> : null}
          <Terms shop={product.shop} />
          <Reviews
            key={id}
            productId={id}
            writeNow={opinar === '1'}
            onReviewed={() => void reload()}
          />
          {product.shop.mine ? null : (
            <View style={{ marginLeft: -space[2] }}>
              <Button
                label={t('tienda.reportKind.products')}
                variant="ghost"
                onPress={() => setReporting(true)}
              />
            </View>
          )}
        </>
      ) : (
        <ProductSkeleton />
      )}
      {reporting ? (
        <ReportSheet kind="products" id={id} onClose={() => setReporting(false)} />
      ) : null}
    </Screen>
  );
}

/** Se llega desde un pedido o un guardado, y quien vende ya lo ha quitado: se dice eso. */
function Gone() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title="" leading={<BackButton />} />}>
      <EmptyState
        icon="tienda"
        title={t('tienda.gone')}
        text={t('tienda.goneText')}
        action={
          <Button
            label={t('tienda.seeProducts')}
            variant="secondary"
            onPress={() => router.dismissTo('/tienda')}
          />
        }
      />
    </Screen>
  );
}
