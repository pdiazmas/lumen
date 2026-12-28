import type { Application } from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Text, announce, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedList } from '@/api/useFocusedList';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { SectionTitle } from '@/shell/ListSection';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification, VerifyScreen } from '@/shell/VerifyFirst';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';
import { ContractList } from './Contracts';
import { SentApplication } from './SentApplication';
import { ShiftSummary } from './ShiftSummary';
import { myContracts } from './lists';
import { STATUS_TONE, isPast, useJobSummary, useWorkDayLabel } from './texts';

const mine = async (after?: string) => {
  const { applications, next } = await trabajoApi.applications(after);
  return { items: applications, next };
};

/** Mis candidaturas con su estado (m-tra-candidaturas; TRA-12). */
export default function Applications() {
  const { t } = useTranslation();
  const date = useFormatDate();
  const summary = useJobSummary();
  const dayLabel = useWorkDayLabel();
  const list = useFocusedList(mine);
  const contracts = useFocusedList(myContracts);
  const reload = async () => {
    await Promise.all([list.reload(), contracts.reload()]);
  };
  const [reading, setReading] = useState<Application | null>(null);
  const [withdrawing, setWithdrawing] = useState<Application | null>(null);
  const withdraw = async (application: Application) => {
    await trabajoApi.withdraw(application.id);
    announce(t('trabajo.deal.withdrew'));
    setWithdrawing(null);
    await reload();
  };
  /** Con el día: el turno de cada semana se llama igual. */
  const named = ({ job }: Application) =>
    [job.title, job.shiftDate && dayLabel(job.shiftDate)].filter(Boolean).join(', ');
  const applications = list.items ?? [];
  // Las que acabaron en contrato ya están arriba, en los contratos: aquí se pliegan.
  const open = applications.filter((application) => !application.hired);
  const hired = applications.filter((application) => application.hired);
  const [showHired, setShowHired] = useState(false);
  const unverified = useNeedsVerification(list.missing || contracts.missing);
  if (unverified) {
    return (
      <VerifyScreen
        title={t('trabajo.applications')}
        text={t('trabajo.verifyFirstText')}
        back="/trabajo/candidaturas"
      />
    );
  }
  return (
    <Screen
      onRefresh={reload}
      failed={list.failed && !list.items}
      stale={(list.failed && Boolean(list.items)) || (contracts.failed && Boolean(contracts.items))}
      loading={(!list.items && !list.failed) || (!contracts.items && !contracts.failed)}
      header={<ScreenHeader title={t('trabajo.applications')} />}
    >
      <ShiftSummary contracts={contracts.items ?? []} />
      <ContractList
        contracts={contracts.items}
        list={contracts}
        // Si no carga nada, la pantalla ya lo dice una vez.
        failed={contracts.failed && Boolean(list.items)}
        // Firmar o rechazar cambia también la candidatura de abajo.
        onChanged={() => void reload()}
      />
      {list.items && contracts.items && !applications.length && !contracts.items.length ? (
        <EmptyState
          icon="documento"
          title={t('trabajo.noApplications')}
          text={t('trabajo.noApplicationsText')}
          action={<Button label={t('trabajo.seeJobs')} onPress={() => router.push('/trabajo')} />}
        />
      ) : null}
      {applications.length ? <SectionTitle>{t('trabajo.applications')}</SectionTitle> : null}
      {(showHired ? [...open, ...hired] : open).map((application) => (
        <Card
          key={application.id}
          onPress={() =>
            router.push({ pathname: '/trabajo/oferta/[id]', params: { id: application.job.id } })
          }
          footer={
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
              <Button
                label={t('trabajo.seeSent')}
                variant="ghost"
                small
                flush
                accessibilityLabel={t('trabajo.seeSentTo', { title: named(application) })}
                onPress={() => setReading(application)}
              />
              {application.hired ? null : (
                <Button
                  label={t('trabajo.withdraw')}
                  variant="ghost"
                  small
                  flush
                  accessibilityLabel={t('trabajo.withdrawFrom', { title: named(application) })}
                  onPress={() => setWithdrawing(application)}
                />
              )}
            </View>
          }
        >
          <View style={{ gap: space[1] }}>
            <Text variant="titleMd">{application.job.title}</Text>
            <Text variant="bodySm" tone="inkMuted">
              {summary(application.job)}
            </Text>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: space[2],
                marginTop: space[1],
              }}
            >
              {application.hired ? (
                <Badge label={t('trabajo.hired')} tone="success" />
              ) : application.toSign ? (
                <Badge label={t('trabajo.toSign')} tone="warning" />
              ) : (
                <Badge
                  label={t(`trabajo.status.${application.status}`)}
                  tone={STATUS_TONE[application.status]}
                />
              )}
              {application.job.shiftDate ? (
                <Badge label={dayLabel(application.job.shiftDate)} icon="calendario" />
              ) : null}
              {application.job.open || application.hired ? null : (
                <Badge
                  label={t(isPast(application.job) ? 'trabajo.pastJob' : 'trabajo.jobClosed')}
                />
              )}
              <Text variant="bodySm" tone="inkMuted">
                {date(application.updatedAt)}
              </Text>
            </View>
          </View>
        </Card>
      ))}
      {hired.length ? (
        <Button
          label={t(showHired ? 'trabajo.hideHired' : 'trabajo.showHired')}
          variant="ghost"
          small
          flush
          expanded={showHired}
          onPress={() => setShowHired(!showHired)}
        />
      ) : null}
      <LoadMore {...list} />
      {reading ? <SentApplication application={reading} onClose={() => setReading(null)} /> : null}
      {withdrawing ? (
        <ConfirmSheet
          title={t('trabajo.withdrawFrom', { title: named(withdrawing) })}
          confirmLabel={t('trabajo.withdraw')}
          text={t(
            withdrawing.status === 'descartada'
              ? 'trabajo.withdrawDiscardedText'
              : 'trabajo.withdrawText',
          )}
          onConfirm={() => withdraw(withdrawing)}
          onClose={() => setWithdrawing(null)}
        />
      ) : null}
    </Screen>
  );
}
