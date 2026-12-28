import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { trabajoApi } from './api';
import { JobListScreen } from './JobListScreen';

/** La primera página abre la alerta; las siguientes son las de su búsqueda. */
async function jobsOf(id: string, after?: string) {
  if (!after) {
    const { jobs, next } = await trabajoApi.openAlert(id);
    return { items: jobs, next };
  }
  const alert = (await trabajoApi.alerts()).alerts.find((saved) => saved.id === id);
  if (!alert) return { items: [] };
  const { jobs, next } = await trabajoApi.jobs({ ...alert.query, after, order: 'recientes' });
  return { items: jobs, next };
}

/** Ofertas de una alerta. Abrirla pone a cero su contador de nuevas (TRA-13). */
export default function AlertJobs() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <JobListScreen
      title={t('trabajo.alertJobs')}
      load={useCallback((after?: string) => jobsOf(id, after), [id])}
      empty={{
        icon: 'buscar',
        title: t('trabajo.noResults'),
        text: t('trabajo.noAlertJobsText'),
      }}
    />
  );
}
