import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { trabajoApi } from './api';
import { JobListScreen } from './JobListScreen';

/** Ofertas de una alerta. Abrirla pone a cero su contador de nuevas (TRA-13). */
export default function AlertJobs() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <JobListScreen
      title={t('trabajo.alertJobs')}
      load={useCallback(() => trabajoApi.openAlert(id), [id])}
      empty={{
        icon: 'buscar',
        title: t('trabajo.noResults'),
        text: t('trabajo.noAlertJobsText'),
      }}
    />
  );
}
