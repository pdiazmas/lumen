import { CUISINES, type Cuisine, type OrderMode, type RestaurantCard } from '@lumen/contracts';
import {
  Badge,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  Text,
  TextField,
  initials,
  radius,
  size,
  space,
  useTheme,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { HomeModules } from './HomeModules';
import { setMode, useCart } from './cartStore';
import { ModeChips } from './ModeChips';
import { isActive, useOrderStatus, useRatingLabel, useRestaurantSummary } from './texts';
import { HorizontalRow } from '@/shell/HorizontalRow';

const QUERY_MIN = 2;

function RestaurantRow({ restaurant, mode }: { restaurant: RestaurantCard; mode: OrderMode }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const summary = useRestaurantSummary();
  const ratingLabel = useRatingLabel();
  const { colors } = useTheme();
  return (
    <Card
      onPress={() =>
        router.push({ pathname: '/comida/restaurante/[id]', params: { id: restaurant.id } })
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: size.avatarLg,
            height: size.avatarLg,
            borderRadius: radius.md,
            backgroundColor: colors.surface2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text variant="titleLg" tone={restaurant.open ? 'ink' : 'inkSubtle'}>
            {initials(restaurant.name)}
          </Text>
        </View>
        <View style={{ flex: 1, gap: space[1] }}>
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

/** El pedido que está en marcha, arriba del todo: es lo que la persona viene a mirar. */
function ActiveOrder() {
  const { t } = useTranslation();
  const status = useOrderStatus();
  const { data } = useFocusedResource(comidaApi.orders);
  const order = data?.orders.find(isActive);
  if (!order) return null;
  return (
    <Card
      title={t('comida.yourOrder', { name: order.restaurantName })}
      description={status(order)}
      onPress={() => router.push({ pathname: '/comida/pedido/[id]', params: { id: order.id } })}
    />
  );
}

/**
 * Portada de Comida (m-com-inicio; COM-02): a domicilio o para recoger, búsqueda, cocinas y los
 * restaurantes con su valoración. «Guardados» enseña solo mis favoritos (COM-07).
 */
export default function ComidaPillar() {
  const { t } = useTranslation();
  const mode = useCart((cart) => cart.mode);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState<Cuisine | null>(null);
  const [saved, setSaved] = useState(false);
  const term = query.trim();
  const q = term.length >= QUERY_MIN ? term : '';
  const { data, failed, reload } = useResource(
    useCallback(
      () =>
        saved
          ? comidaApi.favorites()
          : comidaApi.restaurants({ mode, ...(q ? { q } : {}), ...(cuisine ? { cuisine } : {}) }),
      [saved, mode, q, cuisine],
    ),
  );
  return (
    <View testID="lumen-pillar-module:comida" style={{ flex: 1 }}>
      <Screen
        onRefresh={reload}
        failed={failed && !data}
        header={
          <ScreenHeader
            title={t('nav.comida')}
            big
            actions={
              <IconButton
                icon="calendario"
                label={t('comida.reservations')}
                onPress={() => router.push('/comida/reservas')}
              />
            }
          />
        }
      >
        <ActiveOrder />
        {saved || q || cuisine ? null : <HomeModules />}
        <ModeChips mode={mode} onChange={setMode} />
        <TextField
          label={t('comida.search')}
          search
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          maxLength={40}
        />
        <HorizontalRow>
          <Chip
            label={t('comida.saved')}
            icon="guardar"
            selected={saved}
            onPress={() => setSaved(!saved)}
          />
          <Chip
            label={t('comida.all')}
            selected={!saved && !cuisine}
            onPress={() => {
              setSaved(false);
              setCuisine(null);
            }}
          />
          {CUISINES.map((item) => (
            <Chip
              key={item}
              label={t(`comida.cuisine.${item}`)}
              selected={!saved && cuisine === item}
              onPress={() => {
                setSaved(false);
                setCuisine(item);
              }}
            />
          ))}
        </HorizontalRow>
        <View style={{ gap: space[3] }}>
          {data?.restaurants.length ? (
            <Text variant="titleSm" accessibilityRole="header">
              {t(
                saved
                  ? 'comida.saved'
                  : mode === 'domicilio'
                    ? 'comida.nearYou'
                    : 'comida.toPickUp',
              )}
            </Text>
          ) : null}
          {data?.restaurants.map((restaurant) => (
            <RestaurantRow key={restaurant.id} restaurant={restaurant} mode={mode} />
          ))}
        </View>
        {data && !data.restaurants.length ? (
          <EmptyState
            icon={saved ? 'guardar' : 'buscar'}
            title={t(saved ? 'comida.noSaved' : 'comida.noResults')}
            text={t(saved ? 'comida.noSavedText' : 'comida.noResultsText')}
          />
        ) : null}
        {data ? (
          <ListItem
            icon="comida"
            title={t('comida.owner.manage')}
            subtitle={t('comida.owner.manageText')}
            chevron
            last
            onPress={() => router.push('/comida/mis-restaurantes')}
          />
        ) : null}
      </Screen>
    </View>
  );
}
