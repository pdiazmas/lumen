import type { Dish } from '@lumen/contracts';
import { Badge, Button, IconButton, ListItem, StatusText, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ReportSheet } from '@/shell/ReportSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SoldBy } from '@/shell/SoldBy';
import { canShareToSocial, openSocialTagged, shareToSocial } from '@/shell/shareToSocial';
import { hasVenueJobs, openVenueJobs } from '@/shell/venueJobs';
import { Photo } from '@/shell/Photo';
import { cuisinePhoto } from '@/shell/photos';
import { ListSection } from '@/shell/ListSection';
import { comidaApi } from './api';
import { priceCart, useCart } from './cartStore';
import { DishSheet } from './DishSheet';
import { ListsSheet } from './ListsSheet';
import { useOpening, useRatingLabel, useRestaurantSummary } from './texts';

/** Alto de la foto que abre la ficha. */
const HERO_HEIGHT = 180;

/**
 * Ficha de un restaurante con su carta (m-com-restaurante; COM-04): secciones, platos con precio
 * y el carrito siempre a mano. Arriba, guardarlo en favoritos; debajo del nombre, sus reseñas y la
 * reserva de mesa (COM-06, 07, 18).
 */
export default function Restaurant() {
  const { t } = useTranslation();
  const euros = useEuros();
  const summary = useRestaurantSummary();
  const { id } = useLocalSearchParams<{ id: string }>();
  const ratingLabel = useRatingLabel();
  const opening = useOpening();
  const spokenRating = useRatingLabel('comida.ratingSpoken');
  const {
    data: restaurant,
    failed,
    missing,
    reload,
  } = useFocusedResource(useCallback(() => comidaApi.restaurant(id), [id]));
  const favorite = useAction(async (value: boolean) => {
    await comidaApi.setFavorite(id, value);
    await reload();
  });
  const recommend = useAction(async (value: boolean) => {
    await comidaApi.setRecommended(id, value);
    await reload();
  });
  const cart = useCart();
  const [dish, setDish] = useState<Dish | null>(null);
  const [listing, setListing] = useState(false);
  const [reporting, setReporting] = useState(false);
  if (!restaurant) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        missing={missing}
        header={<ScreenHeader title={t('nav.comida')} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  }
  const priced = priceCart(cart, restaurant);
  const saving = favorite.error ?? recommend.error;
  const inCart = new Map(priced.lines.map((line) => [line.dishId, line.quantity]));
  return (
    <Screen
      stale={failed}
      // El nombre va grande en el cuerpo: repetirlo en la cabecera lo enseñaba dos veces.
      header={
        <ScreenHeader
          title=""
          leading={<BackButton />}
          actions={
            <>
              {canShareToSocial() ? (
                <IconButton
                  icon="compartir"
                  label={t('common.shareToSocial')}
                  onPress={() =>
                    shareToSocial({ kind: 'restaurante', id: restaurant.id }, restaurant.name)
                  }
                />
              ) : null}
              <IconButton
                icon="anadir"
                label={t('comida.lists.saveTo')}
                onPress={() => setListing(true)}
              />
              <IconButton
                icon="guardar"
                label={t(restaurant.favorite ? 'comida.removeFavorite' : 'comida.addFavorite')}
                active={restaurant.favorite}
                onPress={() => void favorite.run(!restaurant.favorite)}
              />
            </>
          }
        />
      }
      footer={
        priced.count ? (
          <Button
            label={t('comida.viewCart', { amount: euros(priced.subtotalCents) })}
            icon="carrito"
            block
            onPress={() => router.push('/comida/carrito')}
          />
        ) : undefined
      }
    >
      <View style={{ gap: space[2] }}>
        <Photo
          source={cuisinePhoto(restaurant.cuisine)}
          height={HERO_HEIGHT}
          rounded="lg"
          dimmed={!restaurant.open}
        />
        <Text variant="titleLg" accessibilityRole="header">
          {restaurant.name}
        </Text>
        <Text tone="inkMuted">{summary(restaurant, priced.mode)}</Text>
        <Text variant="bodySm" tone="inkMuted">
          {restaurant.description}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Badge label={opening(restaurant)} tone={restaurant.open ? 'success' : 'neutral'} />
          {restaurant.delivery ? (
            <Badge
              label={
                restaurant.deliveryFeeCents
                  ? t('comida.deliveryFee', { amount: euros(restaurant.deliveryFeeCents) })
                  : t('comida.freeDelivery')
              }
            />
          ) : null}
          {restaurant.pickup ? <Badge label={t('comida.pickupOffered')} /> : null}
          {restaurant.bookingDiscountPercent ? (
            <Badge
              label={t('comida.bookingDiscount', { percent: restaurant.bookingDiscountPercent })}
              tone="success"
            />
          ) : null}
        </View>
        <Text variant="bodySm" tone="inkMuted">
          {restaurant.address}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {restaurant.reservable ? (
            <Button
              label={t('comida.reserveTable')}
              icon="calendario"
              variant="solid"
              small
              onPress={() =>
                router.push({ pathname: '/comida/reservar/[id]', params: { id: restaurant.id } })
              }
            />
          ) : null}
          <Button
            label={restaurant.rating ? ratingLabel(restaurant.rating) : t('comida.reviews')}
            accessibilityLabel={
              restaurant.rating ? spokenRating(restaurant.rating) : t('comida.reviews')
            }
            icon="estrella"
            variant="secondary"
            small
            onPress={() =>
              router.push({ pathname: '/comida/resenas/[id]', params: { id: restaurant.id } })
            }
          />
          <Button
            label={t(restaurant.recommended ? 'comida.recommended' : 'comida.recommend')}
            // «✓» es elegido en toda la app: sin recomendarlo aún, no va.
            icon={restaurant.recommended ? 'confirmar' : 'anadir'}
            variant={restaurant.recommended ? 'solid' : 'secondary'}
            small
            accessibilityState={{ selected: restaurant.recommended }}
            accessibilityHint={t('comida.recommendHint')}
            onPress={() => void recommend.run(!restaurant.recommended)}
          />
          {hasVenueJobs() ? (
            <Button
              label={t('comida.workHere')}
              icon="trabajo"
              variant="secondary"
              small
              onPress={() => openVenueJobs(restaurant.id, restaurant.name)}
            />
          ) : null}
          {canShareToSocial() ? (
            <Button
              label={t('comida.socialPhotos')}
              icon="galeria"
              variant="secondary"
              small
              onPress={() =>
                openSocialTagged({ kind: 'restaurante', id: restaurant.id }, restaurant.name)
              }
            />
          ) : null}
        </View>
      </View>
      <StatusText message={saving} />
      {restaurant.sections.map((section) => (
        <ListSection key={section.name} title={section.name}>
          {section.dishes.map((item, i) => (
            <ListItem
              key={item.id}
              title={inCart.has(item.id) ? `${inCart.get(item.id)} × ${item.name}` : item.name}
              subtitle={[
                item.diets.map((diet) => t(`comida.diet.${diet}`)).join(' · '),
                item.description,
              ]
                .filter(Boolean)
                .join('\n')}
              amount={euros(item.priceCents)}
              last={i === section.dishes.length - 1}
              onPress={() => setDish(item)}
            />
          ))}
        </ListSection>
      ))}
      {restaurant.sections.length ? null : <Text tone="inkMuted">{t('comida.noMenu')}</Text>}
      {dish ? (
        <DishSheet dish={dish} restaurant={restaurant} onClose={() => setDish(null)} />
      ) : null}
      <SoldBy id={id} load={comidaApi.seller} />
      <View style={{ alignItems: 'flex-start' }}>
        <Button
          label={t('moderation.reportVenue')}
          icon="escudo-alerta"
          variant="ghost"
          small
          onPress={() => setReporting(true)}
        />
      </View>
      {reporting ? (
        <ReportSheet
          title={t('moderation.reportVenue')}
          onSend={(reason) => comidaApi.reportVenue(id, { reason })}
          onClose={() => setReporting(false)}
        />
      ) : null}
      {listing ? <ListsSheet restaurantId={id} onClose={() => setListing(false)} /> : null}
    </Screen>
  );
}
