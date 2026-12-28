import { Button, EmptyState, IconButton, StatusText, Switch, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { unlessGone } from '@/api/unlessGone';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ReportSheet } from '@/shell/ReportSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { useCart } from './cartStore';
import { RestaurantRow } from './RestaurantRow';

/** El enlace que abre la lista en la app de quien lo recibe. */
const listLink = (id: string) => `https://lumen.app/comida/lista/${id}`;

/**
 * Una lista de restaurantes (COM-07). Quien la creó decide si se abre con el enlace, la comparte y
 * la borra; quien llega por el enlace solo la mira.
 */
export default function FoodList() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const mode = useCart((cart) => cart.mode);
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => comidaApi.list(id), [id]),
  );
  const share = useAction(async (shared: boolean) => {
    await comidaApi.shareList(id, shared);
    await reload();
  });
  const [removing, setRemoving] = useState(false);
  const [reporting, setReporting] = useState(false);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !missing && !data}
      loading={!data && !failed}
      header={
        <ScreenHeader
          title={data?.name ?? ''}
          leading={<BackButton />}
          actions={
            data && !data.mine ? (
              <IconButton
                icon="escudo-alerta"
                label={t('moderation.reportList')}
                onPress={() => setReporting(true)}
              />
            ) : undefined
          }
        />
      }
    >
      {missing && !data ? (
        <EmptyState
          icon="guardar"
          title={t('comida.lists.gone')}
          text={t('comida.lists.goneText')}
        />
      ) : null}
      {data?.mine ? (
        <View style={{ gap: space[3] }}>
          <Switch
            label={t('comida.lists.share')}
            description={t('comida.lists.shareText')}
            value={data.shared}
            last
            disabled={share.busy}
            onChange={(shared) => void share.run(shared)}
          />
          <StatusText message={share.error} />
          {data.shared ? (
            <Button
              label={t('comida.lists.send')}
              icon="compartir"
              variant="secondary"
              onPress={() =>
                void Share.share({
                  message: t('comida.lists.message', { name: data.name, link: listLink(id) }),
                })
              }
            />
          ) : null}
        </View>
      ) : null}
      {data?.restaurants.length ? (
        <View style={{ gap: space[3] }}>
          {data.restaurants.map((restaurant) => (
            <RestaurantRow key={restaurant.id} restaurant={restaurant} mode={mode} />
          ))}
        </View>
      ) : null}
      {data && !data.restaurants.length ? (
        <EmptyState
          icon="guardar"
          title={t('comida.lists.noPlaces')}
          text={data.mine ? t('comida.lists.noPlacesText') : undefined}
        />
      ) : null}
      {data?.mine ? (
        <Button
          label={t('comida.lists.remove')}
          variant="ghost"
          onPress={() => setRemoving(true)}
        />
      ) : null}
      {reporting ? (
        <ReportSheet
          title={t('moderation.reportList')}
          onSend={(reason) => comidaApi.reportList(id, { reason })}
          onClose={() => setReporting(false)}
        />
      ) : null}
      {removing && data ? (
        <ConfirmSheet
          title={t('comida.lists.remove')}
          text={t('comida.lists.removeText', { name: data.name })}
          danger
          onConfirm={async () => {
            await unlessGone(comidaApi.removeList(id));
            router.back();
          }}
          onClose={() => setRemoving(false)}
        />
      ) : null}
    </Screen>
  );
}
