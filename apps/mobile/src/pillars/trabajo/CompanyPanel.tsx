import type { JobCard } from '@lumen/contracts';
import { Badge, Button, EmptyState, ListItem } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';
import { ContractList } from './Contracts';

const ACTIVITY_SHOWN = 8;

/**
 * Panel de una empresa (m-emp-panel; TRA-16, EMP-08): sus ofertas con los inscritos, publicar una
 * nueva, cerrar las abiertas y el registro de quién hizo qué.
 */
export default function CompanyPanel() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const jobs = useFocusedResource(useCallback(() => trabajoApi.companyJobs(id), [id]));
  const activity = useFocusedResource(useCallback(() => trabajoApi.activity(id), [id]));
  const contracts = useFocusedResource(useCallback(() => trabajoApi.companyContracts(id), [id]));
  const [closing, setClosing] = useState<JobCard | null>(null);
  const reload = async () => {
    await Promise.all([jobs.reload(), activity.reload(), contracts.reload()]);
  };
  const close = async (job: JobCard) => {
    await trabajoApi.closeJob(job.id);
    setClosing(null);
    await reload();
  };
  const list = jobs.data?.jobs ?? [];
  const log = activity.data?.activity.slice(0, ACTIVITY_SHOWN) ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={jobs.failed && !jobs.data}
      header={<ScreenHeader title={t('trabajo.panel')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('trabajo.publish')}
          icon="anadir"
          variant="primary"
          block
          onPress={() =>
            router.push({ pathname: '/trabajo/empresas/[id]/publicar', params: { id } })
          }
        />
      }
    >
      {jobs.data && !list.length ? (
        <EmptyState icon="documento" title={t('trabajo.noJobs')} text={t('trabajo.noJobsText')} />
      ) : null}
      {list.length ? (
        <ListSection title={t('trabajo.companyJobs')}>
          {list.map((job, i) => (
            <ListItem
              key={job.id}
              title={job.title}
              subtitle={t('trabajo.applicants', { count: job.applicants })}
              trailing={
                job.open ? (
                  <Button
                    label={t('trabajo.close')}
                    variant="ghost"
                    small
                    accessibilityLabel={t('trabajo.closeJob', { title: job.title })}
                    onPress={() => setClosing(job)}
                  />
                ) : (
                  <Badge label={t('trabajo.closed')} />
                )
              }
              last={i === list.length - 1}
              onPress={() =>
                router.push({ pathname: '/trabajo/candidatos/[id]', params: { id: job.id } })
              }
            />
          ))}
        </ListSection>
      ) : null}
      <ContractList contracts={contracts.data?.contracts ?? []} onChanged={() => void reload()} />
      {log.length ? (
        <ListSection title={t('trabajo.activity')}>
          <View>
            {log.map((entry, i) => (
              <ListItem
                key={entry.id}
                title={t(`trabajo.action.${entry.action}`, { subject: entry.subject })}
                subtitle={[entry.actorName, date(entry.at)].filter(Boolean).join(' · ')}
                last={i === log.length - 1}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {closing ? (
        <ConfirmSheet
          title={t('trabajo.closeJob', { title: closing.title })}
          text={t('trabajo.closeJobText')}
          onConfirm={() => close(closing)}
          onClose={() => setClosing(null)}
        />
      ) : null}
    </Screen>
  );
}
