import type { JobCard } from '@lumen/contracts';
import { Badge, Card, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useDayLabel } from '@/shell/calendarDay';
import { Photo } from '@/shell/Photo';
import { jobPhoto } from '@/shell/photos';
import { STATUS_TONE, useJobSummary, useSalary, useShiftHours } from './texts';

/** Una oferta en una lista: el salario va siempre a la vista (TRA-33). */
export function JobRow({ job }: { job: JobCard }) {
  const { t } = useTranslation();
  const salary = useSalary();
  const summary = useJobSummary();
  const dayLabel = useDayLabel();
  const shiftHours = useShiftHours();
  return (
    <Card onPress={() => router.push({ pathname: '/trabajo/oferta/[id]', params: { id: job.id } })}>
      <View style={{ flexDirection: 'row', gap: space[4] }}>
        <Photo source={jobPhoto(job.category)} thumb="lg" dimmed={!job.open} />
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="titleMd">{job.title}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {summary(job)}
          </Text>
          <Text variant="body">{salary(job.salary)}</Text>
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[1] }}
          >
            {job.company.verified ? (
              <Badge label={t('trabajo.verified')} tone="verified" icon="verificado" />
            ) : null}
            <Badge label={t(`trabajo.contract.${job.contract}`)} />
            {job.shiftDate ? <Badge label={dayLabel(job.shiftDate)} icon="calendario" /> : null}
            {job.shiftPlan ? <Badge label={shiftHours(job.shiftPlan)} /> : null}
            {job.signed ? (
              <Badge label={t('trabajo.hired')} tone="success" />
            ) : job.applied ? (
              <Badge label={t(`trabajo.status.${job.applied}`)} tone={STATUS_TONE[job.applied]} />
            ) : (
              <Badge label={t('trabajo.applicants', { count: job.applicants })} />
            )}
            {job.underReview ? (
              <Badge label={t('trabajo.underReview')} tone="warning" />
            ) : job.open ? null : (
              <Badge label={t('trabajo.closed')} />
            )}
          </View>
        </View>
      </View>
    </Card>
  );
}

export function JobRows({ jobs }: { jobs: JobCard[] }) {
  return (
    <View style={{ gap: space[3] }}>
      {jobs.map((job) => (
        <JobRow key={job.id} job={job} />
      ))}
    </View>
  );
}
