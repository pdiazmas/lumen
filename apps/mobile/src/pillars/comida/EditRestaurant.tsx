import type { OwnedRestaurantInput } from '@lumen/contracts';
import { Button, SecurityAlert, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { VenueForm } from './VenueForm';

/** Cerrar el local para siempre: al final de su ficha y con confirmación. */
function CloseVenue({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation();
  const [closing, setClosing] = useState(false);
  const [owed, setOwed] = useState(false);
  const close = async () => {
    try {
      await comidaApi.closeVenue(id);
    } catch (error) {
      // Queda algo por cobrar o por resolver: se dice qué hacer, porque repetirlo no serviría.
      if (!(error instanceof ApiError && error.code === 'ORDERS_OPEN')) throw error;
      setClosing(false);
      setOwed(true);
      return;
    }
    router.dismissTo('/comida/mis-restaurantes');
  };
  return (
    <View style={{ gap: space[3] }}>
      {owed ? <Text tone="danger">{t('comida.owner.closeOwed')}</Text> : null}
      <Button
        label={t('comida.owner.closeVenue')}
        variant="danger"
        block
        onPress={() => setClosing(true)}
      />
      {closing ? (
        <ConfirmSheet
          title={t('comida.owner.closeVenue')}
          text={t('comida.owner.closeVenueText', { name })}
          danger
          onConfirm={close}
          onClose={() => setClosing(false)}
        />
      ) : null}
    </View>
  );
}

/** Corregir la ficha de un local propio, o cerrarlo (COM-28). */
export default function EditRestaurant() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useResource(
    useCallback(() => comidaApi.venue(id), [id]),
  );
  const save = useAction(async (body: OwnedRestaurantInput) => {
    await comidaApi.setVenue(id, body);
    router.back();
  });
  const title = t('comida.owner.details');
  if (!data) {
    return (
      <Screen
        header={<ScreenHeader title={title} leading={<BackButton />} />}
        failed={failed}
        missing={missing}
        onRefresh={reload}
      >
        {null}
      </Screen>
    );
  }
  return (
    <VenueForm
      title={title}
      venue={data}
      save={save}
      notice={
        <SecurityAlert
          tone="info"
          title={t('comida.owner.keptTitle')}
          text={t('comida.owner.keptText')}
        />
      }
    >
      <CloseVenue id={id} name={data.name} />
    </VenueForm>
  );
}
