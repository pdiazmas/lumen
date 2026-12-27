import { ANSWER_MAX, COVER_LETTER_MAX, type Job } from '@lumen/contracts';
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  IconButton,
  KeyValue,
  ListItem,
  SecurityAlert,
  Sheet,
  Text,
  TextField,
  announce,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { canShareToSocial, shareToSocial } from '@/shell/shareToSocial';
import { useTimeAgo } from '@/shell/useFormatDate';
import { useSession } from '@/state/session';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { Lacking } from './Lacking';
import { LetterChoice } from './LetterChoice';
import { NeedProfile } from './NeedProfile';
import { HiddenJob } from './HiddenJob';
import { ReportSheet } from './ReportSheet';
import { SimilarJobs } from './SimilarJobs';
import {
  STATUS_TONE,
  jobStateKey,
  useResponds,
  useSalary,
  useShiftWhen,
  useWorkDayLabel,
} from './texts';

/** Candidatura rápida (TRA-10): las preguntas de la oferta y una carta opcional (TRA-15). */
function ApplySheet({
  visible,
  job,
  onDone,
  onGone,
  onClose,
}: {
  /** Cerrada, conserva lo escrito: tocar fuera sin querer no borra la carta. */
  visible: boolean;
  job: Job;
  onDone: () => void;
  /** Ya no admite candidaturas: la ficha de debajo se pone al día. */
  onGone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dayLabel = useWorkDayLabel();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [coverLetter, setCoverLetter] = useState('');
  const apply = useAction(
    async () => {
      try {
        await trabajoApi.apply(job.id, {
          coverLetter,
          answers: job.questions.map((q) => ({ questionId: q.id, answer: answers[q.id]!.trim() })),
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'JOB_CLOSED') onGone();
        throw error;
      }
      announce(t('trabajo.said.applied'));
      onDone();
    },
    { CONFLICT: 'trabajo.errors.withdrawn' },
  );
  const answer = (id: string, value: string) => setAnswers((all) => ({ ...all, [id]: value }));
  const unanswered = job.questions.filter((q) => !answers[q.id]?.trim());
  const needsProfile = apply.errorCode === 'PROFILE_REQUIRED';
  return (
    <Sheet
      visible={visible}
      title={t('trabajo.applyTo', { title: job.title })}
      onClose={onClose}
      busy={apply.busy}
    >
      <Text tone="inkMuted">{t('trabajo.applyText', { company: job.company.name })}</Text>
      <Button
        label={t('trabajo.applyPrivacy')}
        variant="ghost"
        small
        onPress={() => {
          onClose();
          router.push({ pathname: '/legal/[doc]', params: { doc: 'privacidad' } });
        }}
      />
      {job.shiftDate ? (
        <Text>{t('trabajo.deal.shiftDay', { day: dayLabel(job.shiftDate) })}</Text>
      ) : null}
      {job.questions.map((question) =>
        question.options ? (
          <View
            key={question.id}
            style={{ gap: space[2] }}
            accessibilityRole="radiogroup"
            accessibilityLabel={question.text}
          >
            <Text variant="label">{question.text}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {question.options.map((option) => (
                <Chip
                  key={option}
                  label={option}
                  selected={answers[question.id] === option}
                  onPress={() => answer(question.id, option)}
                />
              ))}
            </View>
          </View>
        ) : (
          <TextField
            key={question.id}
            label={question.text}
            value={answers[question.id] ?? ''}
            onChangeText={(value) => answer(question.id, value)}
            maxLength={ANSWER_MAX}
          />
        ),
      )}
      <LetterChoice current={coverLetter} onPick={setCoverLetter} />
      <TextField
        label={t('trabajo.coverLetter')}
        help={t('common.optional')}
        value={coverLetter}
        onChangeText={setCoverLetter}
        maxLength={COVER_LETTER_MAX}
        multiline
      />
      {needsProfile ? (
        <NeedProfile text={t('trabajo.needProfileText')} jobId={job.id} onGo={onClose} />
      ) : apply.error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {apply.error}
        </Text>
      ) : null}
      <Lacking fields={unanswered.map((q) => q.text)} />
      <Button
        label={t('trabajo.sendApplication')}
        variant="primary"
        block
        loading={apply.busy}
        onPress={unanswered.length ? undefined : () => void apply.run()}
      />
    </Sheet>
  );
}

/**
 * Ficha de una oferta (m-tra-oferta; TRA-10, 11, 20, 33, 36): salario y convenio arriba, quién
 * contrata con su insignia y tiempo de respuesta, e inscribirse con el perfil.
 */
export default function JobScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const salary = useSalary();
  const euros = useEuros();
  const shiftWhen = useShiftWhen();
  const responds = useResponds();
  const ago = useTimeAgo();
  const dayLabel = useWorkDayLabel();
  const {
    data: job,
    failed,
    missing,
    reload,
  } = useFocusedResource(useCallback(() => trabajoApi.job(id), [id]));
  // Quien gestiona la empresa ve su oferta como gestor: sin inscribirse ni avisos para candidatos.
  const mine = useResource(trabajoApi.myCompanies);
  const [sheet, setSheet] = useState<'apply' | 'profile' | 'report' | null>(null);
  const verified = useSession((s) => s.account?.verified);
  // Se mira antes de abrir el formulario: sin perfil, contestar las preguntas sería en balde.
  const start = useAction(async () =>
    setSheet((await trabajoApi.hasProfile()) ? 'apply' : 'profile'),
  );
  const header = (
    <ScreenHeader
      title={t('trabajo.job')}
      leading={<BackButton />}
      actions={
        job && job.open && canShareToSocial() ? (
          <IconButton
            icon="compartir"
            label={t('common.shareToSocial')}
            onPress={() =>
              shareToSocial({ kind: 'oferta', id: job.id }, `${job.title} · ${job.company.name}`)
            }
          />
        ) : undefined
      }
    />
  );
  if (missing || (failed && !job)) {
    return (
      <Screen header={header} failed={failed && !missing} onRefresh={reload}>
        {missing && !verified ? (
          <VerifyFirst text={t('trabajo.verifyFirstText')} back={`/trabajo/oferta/${id}`} />
        ) : null}
        {missing && verified ? (
          <EmptyState
            icon="trabajo"
            title={t('trabajo.gone')}
            text={t('trabajo.goneText')}
            action={
              <Button label={t('trabajo.seeJobs')} onPress={() => router.replace('/trabajo')} />
            }
          />
        ) : null}
      </Screen>
    );
  }
  if (!job)
    return (
      <Screen header={header} loading>
        {null}
      </Screen>
    );
  const { company } = job;
  const manages = Boolean(mine.data?.companies.some((own) => own.id === company.id));
  return (
    <Screen
      onRefresh={reload}
      stale={failed}
      header={header}
      footer={
        manages ? (
          <Button
            label={t('trabajo.panel')}
            variant="secondary"
            block
            onPress={() =>
              router.push({ pathname: '/trabajo/empresas/[id]', params: { id: company.id } })
            }
          />
        ) : job.applied ? (
          <Button
            label={t(job.toSign ? 'trabajo.deal.review' : 'trabajo.seeApplications')}
            variant={job.toSign ? 'primary' : 'secondary'}
            block
            onPress={() => router.push('/trabajo/candidaturas')}
          />
        ) : !job.open ? (
          <Button
            label={t('trabajo.seeJobs')}
            variant="secondary"
            block
            onPress={() => router.navigate('/trabajo')}
          />
        ) : (
          <Button
            label={t('trabajo.apply')}
            variant="primary"
            block
            loading={start.busy}
            onPress={() => void start.run()}
          />
        )
      }
    >
      <View style={{ gap: space[2] }}>
        <Text variant="titleLg" accessibilityRole="header">
          {job.title}
        </Text>
        <Text variant="titleMd">{salary(job.salary)}</Text>
        <Text variant="bodySm" tone="inkMuted">
          {job.salary.agreement}
        </Text>
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[1] }}
        >
          <Badge label={t(`trabajo.province.${job.province}`)} icon="ubicacion" />
          {/* Un turno suelto es siempre por horas: decirlo dos veces no añade nada. */}
          {job.contract === 'turno' ? null : (
            <Badge label={t(`trabajo.schedule.${job.schedule}`)} />
          )}
          <Badge label={t(`trabajo.contract.${job.contract}`)} />
          {job.shiftDate && !job.shiftPlan ? (
            <Badge label={dayLabel(job.shiftDate)} icon="calendario" />
          ) : null}
          {job.signed ? (
            <Badge label={t('trabajo.hired')} tone="success" />
          ) : job.toSign ? (
            <Badge label={t('trabajo.toSign')} tone="warning" />
          ) : job.applied ? (
            <Badge label={t(`trabajo.status.${job.applied}`)} tone={STATUS_TONE[job.applied]} />
          ) : null}
          {job.open ? null : (
            <Badge label={t(jobStateKey(job))} tone={job.underReview ? 'warning' : 'neutral'} />
          )}
        </View>
        {job.shiftPlan ? (
          <View>
            <KeyValue label={t('trabajo.shift.when')} value={shiftWhen(job) ?? ''} />
            <KeyValue
              label={t('trabajo.deal.shift', { count: job.shiftPlan.hours })}
              value={t('trabajo.shift.total', {
                amount: euros(job.shiftPlan.hours * job.salary.minCents),
              })}
              last={!job.shiftPlan.place}
            />
            {job.shiftPlan.place ? (
              <KeyValue label={t('trabajo.shift.place')} value={job.shiftPlan.place} last />
            ) : null}
          </View>
        ) : null}
        <Text variant="bodySm" tone="inkMuted">
          {t('trabajo.publishedAgo', { ago: ago(job.publishedAt) })} ·{' '}
          {t('trabajo.applicants', { count: job.applicants })}
        </Text>
      </View>
      <HiddenJob job={job} />
      {job.open || manages || job.signed ? null : (
        <>
          <SecurityAlert
            tone="info"
            title={t('trabajo.noLongerOpen')}
            text={t('trabajo.noLongerOpenText')}
          />
          <SimilarJobs job={job} />
        </>
      )}
      {job.clash && !manages ? (
        <SecurityAlert tone="info" title={t('trabajo.clash')} text={t('trabajo.clashText')} />
      ) : null}
      <ListItem
        icon="trabajo"
        title={company.name}
        subtitle={
          company.responseHours === null
            ? company.city
            : `${company.city} · ${responds(company.responseHours)}`
        }
        trailing={
          company.verified ? (
            <Badge label={t('trabajo.verified')} tone="verified" icon="verificado" />
          ) : undefined
        }
        chevron
        last
        onPress={() =>
          router.push({ pathname: '/trabajo/empresa/[id]', params: { id: company.id } })
        }
      />
      {company.verified || manages ? null : (
        <SecurityAlert title={t('trabajo.unverified')} text={t('trabajo.unverifiedText')} />
      )}
      <View style={{ gap: space[2] }}>
        <SectionTitle>{t('trabajo.about')}</SectionTitle>
        <Text>{job.description}</Text>
      </View>
      {job.skills.length ? (
        <View style={{ gap: space[2] }}>
          <SectionTitle>{t('trabajo.skills')}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {job.skills.map((skill) => (
              <Badge key={skill} label={skill} />
            ))}
          </View>
        </View>
      ) : null}
      {job.open ? (
        <Button
          label={t('trabajo.sendLink')}
          variant="ghost"
          icon="compartir"
          onPress={() =>
            void Share.share({
              message: `${job.title} · ${company.name}\nhttps://lumen.app/trabajo/oferta/${job.id}`,
            })
          }
        />
      ) : null}
      {manages ? null : (
        <Button
          label={t('trabajo.report')}
          variant="ghost"
          icon="escudo-alerta"
          onPress={() => setSheet('report')}
        />
      )}
      {manages || job.applied ? null : (
        <ApplySheet
          visible={sheet === 'apply'}
          job={job}
          onClose={() => setSheet(null)}
          onGone={() => void reload()}
          onDone={() => {
            setSheet(null);
            void reload();
          }}
        />
      )}
      {sheet === 'profile' ? (
        <Sheet
          visible
          title={t('trabajo.applyTo', { title: job.title })}
          onClose={() => setSheet(null)}
        >
          <NeedProfile
            text={t('trabajo.needProfileText')}
            jobId={job.id}
            onGo={() => setSheet(null)}
          />
        </Sheet>
      ) : null}
      {sheet === 'report' ? (
        <ReportSheet
          title={t('trabajo.report')}
          onSend={(report) => trabajoApi.report(job.id, report)}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </Screen>
  );
}
