import { EmptyState } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedList } from '@/api/useFocusedList';
import { BackButton } from '@/shell/BackButton';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { OrderLines } from './KitchenOrders';

/**
 * Todos los pedidos de un restaurante propio (COM-28), el último primero: qué llevaba cada uno y qué
 * se devolvió y por qué, aunque ya no salga en el panel.
 */
export default function VenueOrders() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const when = useFormatDate({ dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
  const list = useFocusedList(
    useCallback(
      async (before?: string) => {
        const { orders, next } = await comidaApi.venueOrders(id, before);
        return { items: orders, next };
      },
      [id],
    ),
  );
  return (
    <Screen
      onRefresh={list.reload}
      failed={list.failed && !list.items}
      stale={list.failed && !!list.items}
      loading={!list.items && !list.failed}
      missing={list.missing}
      header={<ScreenHeader title={t('comida.owner.orders')} leading={<BackButton />} />}
    >
      {list.items?.length ? (
        <View>
          <OrderLines orders={list.items} when={when} />
        </View>
      ) : null}
      {list.items && !list.items.length ? (
        <EmptyState
          icon="comida"
          title={t('comida.owner.noOrders')}
          text={t('comida.owner.noOrdersText')}
        />
      ) : null}
      <LoadMore {...list} />
    </Screen>
  );
}
