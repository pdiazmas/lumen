import type { Product as ProductData } from '@lumen/contracts';
import { PRODUCT_REVIEW_MAX } from '@lumen/contracts';
import { Button, IconButton, ListItem, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { haptic } from '@/shell/haptics';
import { ListSection } from '@/shell/ListSection';
import { RatingSheet } from '@/shell/RatingSheet';
import { ReportSheet } from '@/shell/ReportSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';
import { addToCart, useShopCart } from './cartStore';
import { PhotoPager } from './PhotoPager';
import { ReportProductSheet } from './ReportProductSheet';
import { useProductFacts, useShippingText } from './texts';
import { useChosenVariant } from './useChosenVariant';

/** Opiniones de quien lo ha recibido, sin su nombre, y dejar la propia (TIE-05). */
function Reviews({ productId, onReviewed }: { productId: string; onReviewed: () => void }) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium' });
  const { data, reload } = useFocusedResource(
    useCallback(() => tiendaApi.reviews(productId), [productId]),
  );
  const [writing, setWriting] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const mine = data?.reviews.find((review) => review.mine);
  if (!data) return null;
  return (
    <ListSection
      title={t('tienda.reviews')}
      action={
        data.canReview ? (
          <Button
            label={t(mine ? 'tienda.editReview' : 'tienda.writeReview')}
            variant="ghost"
            small
            onPress={() => setWriting(true)}
          />
        ) : undefined
      }
    >
      {data.reviews.length ? (
        data.reviews.map((review, i) => (
          <ListItem
            key={review.id}
            title={'★'.repeat(review.stars)}
            accessibilityLabel={`${t('tienda.stars', { count: review.stars })}. ${review.text}`}
            subtitle={[review.text, date(review.updatedAt)].filter(Boolean).join(' · ')}
            last={i === data.reviews.length - 1}
            trailing={
              review.mine ? undefined : (
                <IconButton
                  icon="escudo-alerta"
                  label={t('moderation.reportReview')}
                  onPress={() => setReporting(review.id)}
                />
              )
            }
          />
        ))
      ) : (
        <Text tone="inkMuted">{t('tienda.noReviews')}</Text>
      )}
      {reporting ? (
        <ReportSheet
          title={t('moderation.reportReview')}
          onSend={(reason) => tiendaApi.reportReview(reporting, { reason })}
          onClose={() => setReporting(null)}
        />
      ) : null}
      {writing ? (
        <RatingSheet
          title={t('tienda.writeReview')}
          commentMax={PRODUCT_REVIEW_MAX}
          initial={mine}
          onClose={() => setWriting(false)}
          onSend={async (stars, text) => {
            await tiendaApi.review(productId, { stars, text });
            setWriting(false);
            await reload();
            onReviewed();
          }}
        />
      ) : null}
    </ListSection>
  );
}

function About({ product }: { product: ProductData }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const facts = useProductFacts()(product);
  const shipping = useShippingText();
  const { shop } = product;
  return (
    <>
      <View style={{ gap: space[1] }}>
        <Text variant="displayXl">{euros(product.priceCents)}</Text>
        <Text variant="titleMd" accessibilityRole="header">
          {product.name}
        </Text>
        {facts ? (
          <Text variant="bodySm" tone="inkMuted">
            {facts}
          </Text>
        ) : null}
      </View>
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
    </>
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
  const { variant, picker, canAdd } = useChosenVariant(product);
  const lines = useShopCart((cart) => cart.lines);
  const inCart = lines.length;
  const [reporting, setReporting] = useState(false);
  const save = useAction(async (saved: boolean) => {
    await tiendaApi.setSaved(id, saved);
    await reload();
  });
  const add = () => {
    addToCart(variant!.id);
    haptic.success();
  };
  const buy = () => {
    // Si ya estaba en el carrito, comprar no suma otra unidad.
    if (!lines.some((line) => line.variantId === variant!.id)) addToCart(variant!.id);
    router.push('/tienda/carrito');
  };
  const blocked = product?.shop.mine
    ? 'tienda.isMine'
    : product?.soldOut
      ? 'tienda.soldOut'
      : product && !variant
        ? 'tienda.chooseOption'
        : null;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !product}
      loading={!product && !failed}
      missing={missing}
      resetKey={id}
      header={
        <ScreenHeader
          title=""
          leading={<BackButton />}
          actions={
            product ? (
              <>
                <IconButton
                  icon="guardar"
                  active={product.saved}
                  label={t(product.saved ? 'tienda.unsave' : 'tienda.save')}
                  onPress={() => void save.run(!product.saved)}
                />
                <IconButton
                  icon="carrito"
                  label={t('tienda.openCart', { count: inCart })}
                  dot={inCart > 0}
                  onPress={() => router.push('/tienda/carrito')}
                />
              </>
            ) : undefined
          }
        />
      }
      footer={
        product ? (
          <View style={{ gap: space[2] }}>
            {blocked ? (
              <Text variant="bodySm" tone="inkMuted" align="center">
                {t(blocked)}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('tienda.add')}
                  variant="secondary"
                  block
                  onPress={canAdd ? add : undefined}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button label={t('tienda.buy')} block onPress={canAdd ? buy : undefined} />
              </View>
            </View>
          </View>
        ) : undefined
      }
    >
      {product ? (
        <>
          <PhotoPager photoIds={product.photoIds} name={product.name} />
          <About product={product} />
          {picker}
          {product.description ? <Text>{product.description}</Text> : null}
          <Reviews productId={id} onReviewed={() => void reload()} />
          {product.shop.mine ? null : (
            <Button label={t('tienda.report')} variant="ghost" onPress={() => setReporting(true)} />
          )}
        </>
      ) : null}
      {reporting ? <ReportProductSheet productId={id} onClose={() => setReporting(false)} /> : null}
    </Screen>
  );
}
