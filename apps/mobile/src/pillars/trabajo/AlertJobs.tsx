import { EmptyState } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { JobRows } from './JobRow';

/** Ofertas de una alerta. Abrirla pone a cero su contador de nuevas (TRA-13). */
export default function AlertJobs() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, reload } = useResource(useCallback(() => trabajoApi.openAlert(id), [id]));
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('trabajo.alertJobs')} leading={<BackButton />} />}
    >
      {data && !data.jobs.length ? (
        <EmptyState
          icon="buscar"
          title={t('trabajo.noResults')}
          text={t('trabajo.noAlertJobsText')}
        />
      ) : null}
      <JobRows jobs={data?.jobs ?? []} />
    </Screen>
  );
}
