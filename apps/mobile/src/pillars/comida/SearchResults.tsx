import { ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListSection } from '@/shell/ListSection';
import { useSearchResults, type SearchBlockProps } from '@/shell/useSearchResults';
import { comidaApi } from './api';
import { useRestaurantSummary } from './texts';

const SHOWN = 5;
const search = async (q: string) =>
  (await comidaApi.restaurants({ q })).restaurants.slice(0, SHOWN);

/** Lo que Comida aporta a la búsqueda global (TRV-05): locales por nombre, plato o dieta. */
export default function ComidaSearchResults({ query, onFound }: SearchBlockProps) {
  const { t } = useTranslation();
  const summary = useRestaurantSummary();
  const found = useSearchResults(query, search, onFound);
  if (!found?.length) return null;
  return (
    <ListSection title={t('nav.comida')}>
      <View>
        {found.map((restaurant, i) => (
          <ListItem
            key={restaurant.id}
            icon="comida"
            title={restaurant.name}
            subtitle={summary(restaurant, 'domicilio')}
            chevron
            last={i === found.length - 1}
            onPress={() =>
              router.push({ pathname: '/comida/restaurante/[id]', params: { id: restaurant.id } })
            }
          />
        ))}
      </View>
    </ListSection>
  );
}
