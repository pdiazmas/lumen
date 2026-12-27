import {
  FOOD_SEARCH_MAX,
  CUISINES,
  DIETS,
  RESTAURANTS_SHOWN,
  RESTAURANT_SORTS,
  type Cuisine,
  type Diet,
  type Order,
  type RestaurantCard,
  type RestaurantSort,
} from '@lumen/contracts';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useResourceFor } from '@/api/useResourceFor';
import { refreshVisible } from '@/api/visible';
import { AskCrossing } from '@/features/privacy/AskCrossing';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { RestaurantRow } from './RestaurantRow';
import { HomeModules } from './HomeModules';
import { setMode, useCart } from './cartStore';
import { ModeChips } from './ModeChips';
import { isActive, useOrderStatus } from './texts';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { useSayChange } from '@/shell/useSayChange';

const QUERY_MIN = 2;
/** Pausa entre teclas antes de buscar, para no lanzar una petición por letra. */
const SEARCH_PAUSE_MS = 300;

/** Lo que se espera a lo que va encima del buscador, para que no se mueva al ir a tocarlo. */
const TOP_WAIT_MS = 600;

/** Cuántos locales van antes de la pregunta de los pedidos: llega después y no mueve los filtros. */
const ASK_AFTER = 3;

/** El orden que sigue al actual, en rueda (COM-04). */
const nextSort = (sort: RestaurantSort): RestaurantSort =>
  RESTAURANT_SORTS[(RESTAURANT_SORTS.indexOf(sort) + 1) % RESTAURANT_SORTS.length]!;

/** El pedido que está en marcha, arriba del todo: es lo que la persona viene a mirar. */
function ActiveOrder({ orders }: { orders: Order[] }) {
  const { t } = useTranslation();
  const status = useOrderStatus();
  const order = orders.find(isActive);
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
  const [diet, setDiet] = useState<Diet | null>(null);
  const [saved, setSaved] = useState(false);
  const [sort, setSort] = useState<RestaurantSort>('recomendado');
  const [q, setQ] = useState('');
  useEffect(() => {
    const term = query.trim();
    const timer = setTimeout(
      () => setQ(term.length >= QUERY_MIN ? term : ''),
      // Borrar la búsqueda se nota al momento.
      term ? SEARCH_PAUSE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [query]);
  const home = useFocusedResource(comidaApi.home);
  const recent = useFocusedResource(comidaApi.recentOrders);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), TOP_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const settled = waited || [home, recent].every((top) => top.data !== null || top.failed);
  const filtering = saved || !!q || !!cuisine || !!diet;
  const { data, failed, reload } = useResourceFor(
    useCallback(
      () =>
        saved
          ? comidaApi.favorites()
          : comidaApi.restaurants({
              mode,
              ...(q ? { q } : {}),
              ...(cuisine ? { cuisine } : {}),
              ...(diet ? { diet } : {}),
              ...(sort === 'recomendado' ? {} : { sort }),
            }),
      [saved, mode, q, cuisine, diet, sort],
    ),
  );
  const found = data?.restaurants.length;
  useSayChange(
    found === undefined
      ? null
      : found
        ? t('comida.lists.places', { count: found })
        : t(saved ? 'comida.noSaved' : 'comida.noResults'),
    [saved, mode, q, cuisine, diet, sort].join('|'),
  );
  const row = (restaurant: RestaurantCard) => (
    <RestaurantRow key={restaurant.id} restaurant={restaurant} mode={mode} />
  );
  return (
    <View testID="lumen-pillar-module:comida" style={{ flex: 1 }}>
      <Screen
        onRefresh={refreshVisible}
        stale={failed && !!data}
        loading={!settled || (!data && !failed)}
        header={
          <ScreenHeader
            title={t('nav.comida')}
            big
            actions={
              <>
                <IconButton
                  icon="documento"
                  label={t('comida.lists.title')}
                  onPress={() => router.push('/comida/listas')}
                />
                <IconButton
                  icon="calendario"
                  label={t('comida.reservations')}
                  onPress={() => router.push('/comida/reservas')}
                />
              </>
            }
          />
        }
      >
        {settled ? (
          <>
            {recent.data ? <ActiveOrder orders={recent.data.orders} /> : null}
            {home.data ? <HomeModules data={home.data} hidden={filtering} /> : null}
            <ModeChips mode={mode} onChange={setMode} />
            <TextField
              label={t('comida.search')}
              search
              value={query}
              onChangeText={(text) => {
                setSaved(false);
                setQuery(text);
              }}
              autoCorrect={false}
              maxLength={FOOD_SEARCH_MAX}
            />
            <HorizontalRow>
              <Chip
                label={t('comida.saved')}
                icon="guardar"
                selected={saved}
                onPress={() => {
                  // Los guardados salen todos: la búsqueda y los filtros son para el catálogo.
                  setQuery('');
                  setSaved(!saved);
                }}
              />
              <Chip
                label={t('comida.all')}
                selected={!saved && !cuisine && !diet}
                onPress={() => {
                  setSaved(false);
                  setCuisine(null);
                  setDiet(null);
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
              {DIETS.map((item) => (
                <Chip
                  key={item}
                  label={t(`comida.diet.${item}`)}
                  selected={!saved && diet === item}
                  onPress={() => {
                    setSaved(false);
                    setDiet(diet === item ? null : item);
                  }}
                />
              ))}
            </HorizontalRow>
            {/* En el sitio de la lista: arriba movería los filtros que se están tocando. */}
            {failed && !data ? <LoadError onRetry={reload} /> : null}
            {data?.restaurants.length ? (
              <ListSection
                title={t(
                  saved
                    ? 'comida.saved'
                    : mode === 'domicilio'
                      ? 'comida.mode.domicilio'
                      : 'comida.toPickUp',
                )}
                action={
                  // Los guardados van por cuándo se guardaron.
                  saved ? undefined : (
                    <Button
                      label={t('comida.sortBy', { by: t(`comida.sort.${sort}`) })}
                      variant="ghost"
                      small
                      onPress={() => setSort(nextSort(sort))}
                    />
                  )
                }
              >
                <View style={{ gap: space[3] }}>
                  {saved ? null : (
                    <Text variant="bodySm" tone="inkMuted">
                      {t(`comida.sortHow.${sort}`)}
                    </Text>
                  )}
                  {data.restaurants.slice(0, ASK_AFTER).map(row)}
                  {!filtering && home.data?.again.length ? (
                    <AskCrossing purpose="cross_orders_food" onGranted={home.reload} />
                  ) : null}
                  {data.restaurants.slice(ASK_AFTER).map(row)}
                  {data.restaurants.length >= RESTAURANTS_SHOWN && !saved ? (
                    <Text tone="inkMuted">{t('comida.moreRestaurants')}</Text>
                  ) : null}
                </View>
              </ListSection>
            ) : null}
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
          </>
        ) : null}
      </Screen>
    </View>
  );
}
