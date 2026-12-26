import type { JobCard } from '@lumen/contracts';
import { Badge, Button, EmptyState, ListItem } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { StatGrid } from '@/shell/StatGrid';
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
  const stats = useFocusedResource(useCallback(() => trabajoApi.stats(id), [id]));
  const euros = useEuros();
  const [closing, setClosing] = useState<JobCard | null>(null);
  const reload = async () => {
    await Promise.all([jobs.reload(), activity.reload(), contracts.reload(), stats.reload()]);
  };
  const close = async (job: JobCard) => {
    await trabajoApi.closeJob(job.id);
    setClosing(null);
    await reload();
  };
  const list = jobs.data?.jobs ?? [];
  // Abiertas y cerradas por separado: mezcladas no cuadraban con el contador de arriba.
  const groups = [
    { key: 'openOffers' as const, jobs: list.filter((job) => job.open) },
    { key: 'closedOffers' as const, jobs: list.filter((job) => !job.open) },
  ].filter((group) => group.jobs.length);
  const log = activity.data?.activity.slice(0, ACTIVITY_SHOWN) ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={jobs.failed && !jobs.data}
      loading={!jobs.data && !jobs.failed}
      missing={jobs.missing}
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
      {stats.data ? (
        <StatGrid
          stats={[
            { label: t('trabajo.stats.open'), value: String(stats.data.openJobs) },
            { label: t('trabajo.stats.applications'), value: String(stats.data.applications) },
            { label: t('trabajo.stats.contracts'), value: String(stats.data.contractsSigned) },
            { label: t('trabajo.stats.paid'), value: euros(stats.data.paidCents) },
          ]}
        />
      ) : null}
      {jobs.data && !list.length ? (
        <EmptyState icon="documento" title={t('trabajo.noJobs')} text={t('trabajo.noJobsText')} />
      ) : null}
      {groups.map(({ key, jobs: group }) => (
        <ListSection key={key} title={t(`trabajo.${key}`, { count: group.length })}>
          {group.map((job, i) => (
            <ListItem
              key={job.id}
              title={job.title}
              subtitle={t('trabajo.applicants', { count: job.applicants })}
              accessibilityLabel={`${job.title}. ${t(job.open ? 'trabajo.openJob' : 'trabajo.closed')}. ${t('trabajo.applicants', { count: job.applicants })}`}
              trailingControl={job.open}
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
              last={i === group.length - 1}
              onPress={() =>
                router.push({ pathname: '/trabajo/candidatos/[id]', params: { id: job.id } })
              }
            />
          ))}
        </ListSection>
      ))}
      <ContractList contracts={contracts.data?.contracts ?? []} onChanged={() => void reload()} />
      <ListItem
        icon="social"
        title={t('trabajo.team.title')}
        subtitle={t('trabajo.team.entryText')}
        chevron
        last
        onPress={() => router.push({ pathname: '/trabajo/empresas/[id]/equipo', params: { id } })}
      />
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
