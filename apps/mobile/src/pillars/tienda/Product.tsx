import type { Product as ProductData } from '@lumen/contracts';
import { Button, ListItem, StatusText, Text, space } from '@lumen/ui';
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
import { Gone } from './Gone';
import { PhotoPager } from './PhotoPager';
import { ProductActions } from './ProductActions';
import { ReportSheet } from './ReportSheet';
import { Reviews } from './Reviews';
import { ProductSkeleton } from './skeletons';
import { useProductFacts, useShippingText } from './texts';
import { ShopProblems } from './ShopProblems';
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
      <ShopProblems percent={shop.problemPercent} />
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
  const { id } = useLocalSearchParams<{ id: string }>();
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
  if (missing) return <Gone title="" />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !product}
      stale={failed && !!product}
      resetKey={id}
      header={
        <ScreenHeader
          title=""
          leading={<BackButton />}
          actions={product ? <ProductActions product={product} save={save} /> : undefined}
        />
      }
      footer={
        product ? (
          <View style={{ gap: space[2] }}>
            {/* El corazón está arriba y la ficha puede estar bajada: aquí se ve siempre. */}
            <StatusText message={save.error} />
            <BuyBar key={id} product={product} choice={choice} />
          </View>
        ) : undefined
      }
    >
      {product ? (
        <>
          <PhotoPager photoIds={product.photoIds} name={product.name} />
          <Heading product={product} />
          {product.paused ? <Text>{t('tienda.shopPaused')}</Text> : null}
          {choice.picker}
          {product.description ? <Text>{product.description}</Text> : null}
          <Terms shop={product.shop} />
          <Reviews key={id} productId={id} onReviewed={() => void reload()} />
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
      ) : failed ? null : (
        <ProductSkeleton />
      )}
      {reporting ? (
        <ReportSheet kind="products" id={id} onClose={() => setReporting(false)} />
      ) : null}
    </Screen>
  );
}
