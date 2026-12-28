import type { JobCard } from '@lumen/contracts';
import { Badge, Card, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Photo } from '@/shell/Photo';
import { jobPhoto } from '@/shell/photos';
import {
  STATUS_TONE,
  jobStateKey,
  useJobSummary,
  useSalary,
  useShiftHours,
  useWorkDayLabel,
} from './texts';

/** Una oferta en una lista: el salario va siempre a la vista (TRA-33). */
export function JobRow({ job, onOpen }: { job: JobCard; onOpen?: () => void }) {
  const { t } = useTranslation();
  const salary = useSalary();
  const summary = useJobSummary();
  const dayLabel = useWorkDayLabel();
  const shiftHours = useShiftHours();
  return (
    <Card
      onPress={() => {
        onOpen?.();
        router.push({ pathname: '/trabajo/oferta/[id]', params: { id: job.id } });
      }}
    >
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
            {job.shiftPlan ? <Badge label={shiftHours(job.shiftDate!, job.shiftPlan)} /> : null}
            {job.signed ? (
              <Badge label={t('trabajo.hired')} tone="success" />
            ) : job.applied ? (
              <Badge label={t(`trabajo.status.${job.applied}`)} tone={STATUS_TONE[job.applied]} />
            ) : (
              <Badge label={t('trabajo.applicants', { count: job.applicants })} />
            )}
            {job.open ? null : (
              <Badge label={t(jobStateKey(job))} tone={job.underReview ? 'warning' : 'neutral'} />
            )}
          </View>
        </View>
      </View>
    </Card>
  );
}

export function JobRows({ jobs, onOpen }: { jobs: JobCard[]; onOpen?: () => void }) {
  return (
    <View style={{ gap: space[3] }}>
      {jobs.map((job) => (
        <JobRow key={job.id} job={job} onOpen={onOpen} />
      ))}
    </View>
  );
}
