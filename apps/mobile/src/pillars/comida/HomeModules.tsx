import type { PublicProfile, RestaurantCard } from '@lumen/contracts';
import { Card, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { AskCrossing } from '@/features/privacy/AskCrossing';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { joinList } from '@/shell/joinList';
import { SectionTitle } from '@/shell/ListSection';
import { comidaApi } from './api';

const TILE_WIDTH = 220;
export const firstName = (p: PublicProfile) => p.displayName?.split(' ')[0] ?? `@${p.username}`;

function Module({
  title,
  items,
}: {
  title: string;
  items: { restaurant: RestaurantCard; note: string }[];
}) {
  if (!items.length) return null;
  return (
    <View style={{ gap: space[2] }}>
      <SectionTitle>{title}</SectionTitle>
      <HorizontalRow gap={space[3]}>
        {items.map(({ restaurant, note }) => (
          <View key={restaurant.id} style={{ width: TILE_WIDTH }}>
            <Card
              title={restaurant.name}
              titleLines={2}
              description={note}
              onPress={() =>
                router.push({ pathname: '/comida/restaurante/[id]', params: { id: restaurant.id } })
              }
            />
          </View>
        ))}
      </HorizontalRow>
    </View>
  );
}

/**
 * Módulos personales de la portada de Comida (COM-01, COM-08, COM-19): donde ya pides, sitios de la
 * cocina que más pides, lo que recomienda la gente a la que sigues y descuentos por reservar. Un
 * módulo sin nada no se pinta; si no cargan, la portada sigue con la lista de siempre.
 */
export function HomeModules() {
  const { t } = useTranslation();
  const { data, reload } = useFocusedResource(comidaApi.home);
  if (!data) return null;
  const cuisine = (restaurant: RestaurantCard) => ({
    restaurant,
    note: t(`comida.cuisine.${restaurant.cuisine}`),
  });
  return (
    <>
      <Module title={t('comida.home.again')} items={data.again.map(cuisine)} />
      {data.again.length ? <AskCrossing purpose="cross_orders_food" onGranted={reload} /> : null}
      <Module
        title={t('comida.home.friends')}
        items={data.friends.map(({ restaurant, people, others }) => ({
          restaurant,
          note: t('comida.home.recommendedBy', {
            names: joinList(people.map(firstName), t),
            count: others,
          }),
        }))}
      />
      {/* Sin historial o sin permiso no es para nadie en particular: ya salen en los descuentos. */}
      {data.personal === false ? null : (
        <Module title={t('comida.home.forYou')} items={data.forYou.map(cuisine)} />
      )}
      <Module
        title={t('comida.home.deals')}
        items={data.deals.map((restaurant) => ({
          restaurant,
          note: t('comida.bookingDiscount', { percent: restaurant.bookingDiscountPercent }),
        }))}
      />
    </>
  );
}
