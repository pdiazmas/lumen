import type { OrderMode, RestaurantCard } from '@lumen/contracts';
import { Badge, Card, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { Photo } from '@/shell/Photo';
import { cuisinePhoto } from '@/shell/photos';
import { useRatingLabel, useRestaurantSummary } from './texts';

/** Un restaurante en una lista: foto de su cocina, resumen y lo que importa para decidir. */
export function RestaurantRow({
  restaurant,
  mode,
}: {
  restaurant: RestaurantCard;
  mode: OrderMode;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const summary = useRestaurantSummary();
  const ratingLabel = useRatingLabel();
  return (
    <Card
      onPress={() =>
        router.push({ pathname: '/comida/restaurante/[id]', params: { id: restaurant.id } })
      }
    >
      <View style={{ gap: space[3] }}>
        <Photo source={cuisinePhoto(restaurant.cuisine)} dimmed={!restaurant.open} />
        <View style={{ gap: space[1] }}>
          <Text variant="titleMd">{restaurant.name}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {summary(restaurant, mode)}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {restaurant.open ? null : <Badge label={t('comida.closed')} />}
            {restaurant.rating ? (
              <Badge label={ratingLabel(restaurant.rating)} icon="estrella" />
            ) : null}
            {restaurant.bookingDiscountPercent ? (
              <Badge
                label={t('comida.bookingDiscount', { percent: restaurant.bookingDiscountPercent })}
              />
            ) : null}
            {mode === 'domicilio' ? (
              <Badge
                label={
                  restaurant.deliveryFeeCents
                    ? t('comida.deliveryFee', { amount: euros(restaurant.deliveryFeeCents) })
                    : t('comida.freeDelivery')
                }
              />
            ) : null}
          </View>
        </View>
      </View>
    </Card>
  );
}
