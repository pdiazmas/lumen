import type { JobCard, MyCompany } from '@lumen/contracts';
import { Badge, Button, EmptyState, ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useSession } from '@/state/session';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { StatGrid } from '@/shell/StatGrid';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';
import { CloseJob } from './CloseJob';
import { CompanySheet } from './CompanySheet';
import { isOwed } from './contractState';
import { ContractList } from './Contracts';
import { JobRows } from './JobRow';

const ACTIVITY_SHOWN = 8;

const stateKey = (job: JobCard) => {
  if (job.underReview) return 'trabajo.underReview';
  return job.open ? 'trabajo.openJob' : 'trabajo.closed';
};

/** Salir del equipo por decisión propia; el propietario no puede (EMP-01). */
function LeaveCompany({ id }: { id: string }) {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const me = useSession((state) => state.account?.id);
  if (!me) return null;
  return (
    <>
      <Button
        label={t('trabajo.team.leave')}
        variant="ghost"
        tone="danger"
        onPress={() => setLeaving(true)}
      />
      {leaving ? (
        <ConfirmSheet
          title={t('trabajo.team.leave')}
          text={t('trabajo.team.leaveText')}
          onConfirm={async () => {
            await trabajoApi.removeMember(id, me);
            setLeaving(false);
            router.back();
          }}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </>
  );
}

/** Lo que ve quien está en el equipo sin gestionar: las ofertas de su empresa y cómo salir. */
function EmployeePanel({ id, title }: { id: string; title: string }) {
  const { t } = useTranslation();
  const jobs = useFocusedResource(useCallback(() => trabajoApi.companyJobs(id), [id]));
  return (
    <Screen
      onRefresh={jobs.reload}
      failed={jobs.failed && !jobs.data}
      missing={jobs.missing}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
    >
      <Text tone="inkMuted">{t('trabajo.employeePanel')}</Text>
      {jobs.data && !jobs.data.jobs.length ? (
        <EmptyState icon="documento" title={t('trabajo.noOpenJobs')} />
      ) : null}
      <JobRows jobs={jobs.data?.jobs ?? []} />
      <LeaveCompany id={id} />
    </Screen>
  );
}

/** Panel de una empresa: el completo para quien la gestiona, el justo para el resto del equipo. */
export default function CompanyPanel() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const mine = useFocusedResource(trabajoApi.myCompanies);
  const { t } = useTranslation();
  const company = mine.data?.companies.find((own) => own.id === id);
  // El nombre va en el título: quien lleva dos empresas tiene que saber en cuál publica o paga.
  const title = company?.name ?? t('trabajo.panel');
  if (!mine.data && !mine.failed) {
    return <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>{null}</Screen>;
  }
  if (company?.role === 'empleado') return <EmployeePanel id={id} title={title} />;
  return <ManagerPanel id={id} title={title} company={company} onEdited={mine.reload} />;
}

/**
 * Gestión de una empresa (m-emp-panel; TRA-16, EMP-08): sus ofertas con los inscritos, publicar una
 * nueva, cerrar las abiertas y el registro de quién hizo qué.
 */
function ManagerPanel({
  id,
  title,
  company,
  onEdited,
}: {
  id: string;
  title: string;
  /** Falta si no han cargado mis empresas: el panel sale igual. */
  company?: MyCompany;
  onEdited: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const jobs = useFocusedResource(useCallback(() => trabajoApi.companyJobs(id), [id]));
  const activity = useFocusedResource(useCallback(() => trabajoApi.activity(id), [id]));
  const contracts = useFocusedResource(useCallback(() => trabajoApi.companyContracts(id), [id]));
  const stats = useFocusedResource(useCallback(() => trabajoApi.stats(id), [id]));
  const euros = useEuros();
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState<JobCard | null>(null);
  const reload = async () => {
    await Promise.all([jobs.reload(), activity.reload(), contracts.reload(), stats.reload()]);
  };
  const inscribed = (job: JobCard) =>
    [
      t('trabajo.applicants', { count: job.applicants }),
      job.hires ? t('trabajo.hires', { count: job.hires }) : null,
    ]
      .filter(Boolean)
      .join(' · ');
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
      header={<ScreenHeader title={title} leading={<BackButton />} />}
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
      {company?.unseen ? (
        <SecurityAlert title={t('trabajo.unseen')} text={t('trabajo.unseenText')} />
      ) : null}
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
      {/* Lo que se debe, antes que nada: debajo de las ofertas no se veía. */}
      <ContractList
        title={t('trabajo.deal.owedList')}
        contracts={contracts.data?.contracts.filter(isOwed) ?? []}
        failed={false}
        onChanged={() => void reload()}
      />
      {jobs.data && !list.length ? (
        <EmptyState icon="documento" title={t('trabajo.noJobs')} text={t('trabajo.noJobsText')} />
      ) : null}
      {groups.map(({ key, jobs: group }) => (
        <ListSection key={key} title={t(`trabajo.${key}`, { count: group.length })}>
          {group.map((job, i) => (
            <ListItem
              key={job.id}
              title={job.title}
              subtitle={inscribed(job)}
              accessibilityLabel={`${job.title}. ${t(stateKey(job))}. ${inscribed(job)}`}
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
                  <Badge label={t(stateKey(job))} tone={job.underReview ? 'warning' : 'neutral'} />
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
      <ContractList
        contracts={contracts.data?.contracts.filter((c) => !isOwed(c)) ?? null}
        failed={contracts.failed}
        onChanged={() => void reload()}
      />
      {company?.role === 'propietario' ? (
        <ListItem
          icon="editar"
          title={t('trabajo.editCompany')}
          subtitle={t('trabajo.editCompanyText')}
          chevron
          onPress={() => setEditing(true)}
        />
      ) : null}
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
      {company?.role === 'gestor' ? <LeaveCompany id={id} /> : null}
      {editing ? (
        <CompanySheet
          company={company}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void onEdited();
            void reload();
          }}
        />
      ) : null}
      {closing ? (
        <CloseJob
          job={closing}
          onDone={() => {
            setClosing(null);
            void reload();
          }}
          onClose={() => setClosing(null)}
        />
      ) : null}
    </Screen>
  );
}
