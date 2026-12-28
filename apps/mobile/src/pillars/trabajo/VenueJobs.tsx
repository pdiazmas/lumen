import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { trabajoApi } from './api';
import { JobListScreen } from './JobListScreen';

/** Ofertas abiertas de un restaurante de Comida (TRA-29): se llega desde su ficha. */
export default function VenueJobs() {
  const { t } = useTranslation();
  const { id, nombre } = useLocalSearchParams<{ id: string; nombre?: string }>();
  return (
    <JobListScreen
      title={nombre || t('trabajo.venue.title')}
      load={useCallback(async () => ({ items: (await trabajoApi.restaurantJobs(id)).jobs }), [id])}
      empty={{
        icon: 'trabajo',
        title: t('trabajo.venue.none'),
        text: t('trabajo.venue.noneText'),
      }}
    />
  );
}
