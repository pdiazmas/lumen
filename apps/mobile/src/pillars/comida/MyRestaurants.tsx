import { Badge, Button, EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { useRatingLabel } from './texts';

/** Mis restaurantes (COM-28): los que gestiono, y dar de alta uno nuevo. */
export default function MyRestaurants() {
  const { t } = useTranslation();
  const ratingLabel = useRatingLabel();
  const { data, failed, reload } = useFocusedResource(comidaApi.myRestaurants);
  const restaurants = data?.restaurants ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.owner.mine')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('comida.owner.open')}
          icon="anadir"
          block
          onPress={() => router.push('/comida/abrir')}
        />
      }
    >
      {data && !restaurants.length ? (
        <EmptyState
          icon="comida"
          title={t('comida.owner.none')}
          text={t('comida.owner.noneText')}
        />
      ) : null}
      <View>
        {restaurants.map((restaurant, i) => (
          <ListItem
            key={restaurant.id}
            icon="comida"
            title={restaurant.name}
            subtitle={[
              restaurant.toAnswer && t('comida.owner.toAnswer', { count: restaurant.toAnswer }),
              restaurant.toPrepare && t('comida.owner.toPrepare', { count: restaurant.toPrepare }),
              restaurant.rating ? ratingLabel(restaurant.rating) : t('comida.owner.noRating'),
            ]
              .filter(Boolean)
              .join(' · ')}
            trailing={
              <Badge
                label={t(
                  restaurant.paused
                    ? 'comida.owner.paused'
                    : restaurant.open
                      ? 'comida.open'
                      : 'comida.closed',
                )}
                tone={restaurant.open ? 'success' : 'neutral'}
              />
            }
            chevron
            last={i === restaurants.length - 1}
            onPress={() =>
              router.push({ pathname: '/comida/panel/[id]', params: { id: restaurant.id } })
            }
          />
        ))}
      </View>
    </Screen>
  );
}
