import type { ComidaHome, PublicProfile, RestaurantCard } from '@lumen/contracts';
import { Card, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AskCrossing } from '@/features/privacy/AskCrossing';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { joinList } from '@/shell/joinList';
import { SectionTitle } from '@/shell/ListSection';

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
              description={[note, restaurant.where].filter(Boolean).join(' · ')}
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
 * módulo sin nada no se pinta.
 */
export function HomeModules({
  data,
  reload,
  hidden,
}: {
  data: ComidaHome;
  reload: () => Promise<unknown>;
  /** Con un filtro no se ven, pero siguen montados: al quitarlo no se vuelven a pedir. */
  hidden: boolean;
}) {
  const { t } = useTranslation();
  const cuisine = (restaurant: RestaurantCard) => ({
    restaurant,
    note: t(`comida.cuisine.${restaurant.cuisine}`),
  });
  // Sin historial o sin permiso no es para nadie en particular: ya salen en los descuentos.
  const forYou = data.personal === false ? [] : data.forYou;
  if (![data.again, data.friends, forYou, data.deals].some((items) => items.length)) return null;
  return (
    <View style={{ gap: space[6], display: hidden ? 'none' : 'flex' }}>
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
      <Module title={t('comida.home.forYou')} items={forYou.map(cuisine)} />
      <Module
        title={t('comida.home.deals')}
        items={data.deals.map((restaurant) => ({
          restaurant,
          note: t('comida.bookingDiscount', { percent: restaurant.bookingDiscountPercent }),
        }))}
      />
    </View>
  );
}
