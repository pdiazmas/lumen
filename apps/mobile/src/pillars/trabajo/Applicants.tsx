import {
  APPLICANT_GROUPS,
  APPLICATION_NEXT,
  JOB_OPEN_DAYS,
  type Applicant,
  type ApplicantGroup,
  type ApplicantList,
  type ApplicationStatusUpdate,
  type Job,
} from '@lumen/contracts';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  SecurityAlert,
  StatusText,
  Text,
  announce,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedList } from '@/api/useFocusedList';
import { useFocusedResource } from '@/api/useFocusedResource';
import { CardHeading } from '@/shell/CardHeading';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { ApplicantProfile } from './ApplicantProfile';
import { CloseJob } from './CloseJob';
import { ContractSheet } from './ContractSheet';
import { HiddenJob } from './HiddenJob';
import { STATUS_TONE, isPast, useSalary, useShiftWhen } from './texts';

type Next = ApplicationStatusUpdate['status'];

const SKILLS_FOLDED = 3;
const LETTER_LINES = 3;

function ApplicantCard({
  applicant,
  job,
  onChanged,
}: {
  applicant: Applicant;
  /** `null` mientras no carga: sin saber si es un turno no se puede enviar el contrato. */
  job: Job | null;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { profile } = applicant;
  const setStatus = async (status: Next) => {
    await trabajoApi.setStatus(applicant.id, { status });
    announce(
      t('trabajo.said.moved', { name: profile.name, status: t(`trabajo.status.${status}`) }),
    );
  };
  const move = useAction(async (status: Next) => {
    await setStatus(status);
    onChanged();
  });
  // De quien se descartó, el servidor solo manda el nombre y el titular; de quien no está, el nombre.
  const hidden = applicant.status === 'descartada' || applicant.away;
  const [discarding, setDiscarding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const latest = profile.experience[0];
  // Plegada, lo justo para comparar personas; el resto, en el perfil completo.
  const skills = expanded ? profile.skills : profile.skills.slice(0, SKILLS_FOLDED);
  const [contracting, setContracting] = useState(false);
  const canContract =
    applicant.status === 'finalista' && !applicant.contracted && !applicant.own && !applicant.away;
  // Con un contrato vivo solo cabe descartar; firmado, o si es la propia, no se decide nada.
  const moves =
    applicant.hired || applicant.own
      ? []
      : APPLICATION_NEXT[applicant.status].filter(
          (status) => status === 'descartada' || !(applicant.contracted || applicant.away),
        );
  // De finalista a en proceso es dar un paso atrás: se puede, pero no compite con contratar.
  const isBack = (status: Next) => applicant.status === 'finalista' && status === 'en-proceso';
  const moveLabel = (status: Next) =>
    t(isBack(status) ? 'trabajo.moveBack' : `trabajo.moveTo.${status}`);
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={profile.name}
          subtitle={applicant.away ? t('trabajo.away') : profile.headline}
          trailing={
            applicant.hired ? (
              <Badge label={t('trabajo.hired')} tone="success" />
            ) : (
              <Badge
                label={t(`trabajo.status.${applicant.status}`)}
                tone={STATUS_TONE[applicant.status]}
              />
            )
          }
        />
        {applicant.rating || applicant.workedBefore ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {applicant.workedBefore ? (
              <Badge
                label={t('trabajo.workedBefore', { count: applicant.workedBefore })}
                icon="confirmar"
                tone="success"
              />
            ) : null}
            {applicant.rating ? (
              <Badge label={t('trabajo.rate.summary', applicant.rating)} icon="estrella" />
            ) : null}
          </View>
        ) : null}
        {hidden ? null : (
          <Text variant="bodySm" tone="inkMuted">
            {[
              t(`trabajo.province.${profile.province}`),
              t(`trabajo.available.${profile.availability}`),
              latest ? `${latest.role}, ${latest.company}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
        {skills.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {skills.map((skill) => (
              <Badge key={skill} label={skill} />
            ))}
            {skills.length < profile.skills.length ? (
              <Badge label={`+${profile.skills.length - skills.length}`} />
            ) : null}
          </View>
        ) : null}
        {expanded ? <ApplicantProfile profile={profile} /> : null}
        {hidden ? null : (
          <Button
            label={t(expanded ? 'trabajo.hideProfile' : 'trabajo.showProfile')}
            variant="ghost"
            small
            flush
            expanded={expanded}
            accessibilityLabel={t(expanded ? 'trabajo.hideProfileOf' : 'trabajo.showProfileOf', {
              name: profile.name,
            })}
            onPress={() => setExpanded(!expanded)}
          />
        )}
        {applicant.answers.map((entry, i) => (
          <View key={`${i}:${entry.question}`}>
            <Text variant="label" tone="inkMuted">
              {entry.question}
            </Text>
            <Text>{entry.answer}</Text>
          </View>
        ))}
        {applicant.coverLetter ? (
          <Text numberOfLines={expanded ? undefined : LETTER_LINES}>{applicant.coverLetter}</Text>
        ) : null}
        {applicant.own ? <Text tone="inkMuted">{t('trabajo.ownApplication')}</Text> : null}
        {move.error ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {move.error}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {canContract && job ? (
            <Button
              label={t('trabajo.deal.send')}
              variant="solid"
              small
              accessibilityLabel={t('trabajo.deal.sendTo', { name: profile.name })}
              onPress={() => {
                move.reset();
                setContracting(true);
              }}
            />
          ) : null}
          {applicant.chatWith ? (
            <Button
              label={t('trabajo.chat')}
              icon="chat"
              variant="secondary"
              small
              accessibilityLabel={t('trabajo.chatWith', { name: profile.name })}
              onPress={() =>
                router.push({
                  pathname: '/mensajes/[id]',
                  params: { id: applicant.chatWith!, modo: 'work' },
                })
              }
            />
          ) : null}
          {applicant.contracted && !applicant.hired ? (
            <Badge label={t('trabajo.deal.sent')} tone="success" />
          ) : null}
          {moves.map((status) => (
            <Button
              key={status}
              label={moveLabel(status)}
              variant={status === 'descartada' || isBack(status) ? 'ghost' : 'secondary'}
              small
              accessibilityLabel={t('trabajo.moveToFor', {
                action: moveLabel(status),
                name: profile.name,
              })}
              onPress={
                move.busy
                  ? undefined
                  : () => {
                      move.reset();
                      if (status === 'descartada') setDiscarding(true);
                      else void move.run(status);
                    }
              }
            />
          ))}
        </View>
      </View>
      {discarding ? (
        <ConfirmSheet
          title={t('trabajo.discardName', { name: profile.name })}
          confirmLabel={t('trabajo.moveTo.descartada')}
          text={t(applicant.contracted ? 'trabajo.discardContractText' : 'trabajo.discardText')}
          onConfirm={async () => {
            await setStatus('descartada');
            setDiscarding(false);
            onChanged();
          }}
          onClose={() => setDiscarding(false)}
        />
      ) : null}
      {canContract && job ? (
        <ContractSheet
          visible={contracting}
          applicant={applicant}
          job={job}
          onClose={() => setContracting(false)}
          onDone={() => {
            setContracting(false);
            onChanged();
          }}
        />
      ) : null}
    </Card>
  );
}

/** Lo que se puede hacer con la oferta: corregirla, cerrarla o volver a abrirla (D-240). */
function ManageJob({
  job,
  hired,
  onChanged,
}: {
  job: Job;
  /** Ya ha firmado alguien. */
  hired: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [closing, setClosing] = useState(false);
  const reopen = useAction(
    async () => {
      await trabajoApi.reopenJob(job.id);
      announce(t('trabajo.said.reopened'));
      onChanged();
    },
    { LIMIT_REACHED: 'trabajo.jobsLimit', SALARY_BELOW_MINIMUM: 'trabajo.belowMinimumText' },
  );
  if (job.underReview || job.removed) return null;
  const publish = (params: { oferta: string } | { copiar: string }) =>
    router.push({
      pathname: '/trabajo/empresas/[id]/publicar',
      params: { id: job.company.id, ...params },
    });
  return (
    <View style={{ gap: space[3] }}>
      {job.open && hired ? (
        <SecurityAlert
          tone="info"
          title={t('trabajo.alreadyHired')}
          text={t('trabajo.alreadyHiredText')}
        />
      ) : null}
      {job.belowMinimum ? (
        <SecurityAlert title={t('trabajo.belowMinimum')} text={t('trabajo.belowMinimumText')} />
      ) : null}
      {job.stale ? (
        <SecurityAlert
          title={t('trabajo.stale')}
          text={t('trabajo.staleText', { count: JOB_OPEN_DAYS })}
        />
      ) : null}
      <StatusText message={reopen.error} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {job.open || job.belowMinimum || isPast(job) ? null : (
          <Button
            label={t('trabajo.reopen')}
            variant="secondary"
            small
            loading={reopen.busy}
            onPress={() => void reopen.run()}
          />
        )}
        {isPast(job) ? null : (
          <Button
            label={t('trabajo.editJob')}
            variant={job.open || job.belowMinimum ? 'secondary' : 'ghost'}
            small
            onPress={() => publish({ oferta: job.id })}
          />
        )}
        {job.open || job.belowMinimum || job.stale ? (
          <Button
            label={t('trabajo.closeOffer')}
            variant="ghost"
            small
            onPress={() => setClosing(true)}
          />
        ) : null}
        <Button
          label={t('trabajo.repeatJob')}
          variant={job.open ? 'ghost' : 'secondary'}
          small
          onPress={() => publish({ copiar: job.id })}
        />
      </View>
      {closing ? (
        <CloseJob
          job={job}
          onDone={() => {
            setClosing(false);
            onChanged();
          }}
          onClose={() => setClosing(false)}
        />
      ) : null}
    </View>
  );
}

/** Candidatos de una oferta (m-emp-candidatos; TRA-12, TRA-15): perfil, respuestas y estado. */
export default function Applicants() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [status, setStatus] = useState<ApplicantGroup>();
  const [totals, setTotals] = useState<ApplicantList['totals']>();
  const list = useFocusedList(
    useCallback(
      async (after?: string) => {
        const page = await trabajoApi.applicants(id, { after, status });
        setTotals(page.totals);
        return { items: page.applicants, next: page.next };
      },
      [id, status],
    ),
  );
  const { items, failed, missing, reload } = list;
  // La oferta dice si es un turno suelto: de eso dependen las horas y el día del contrato.
  const job = useFocusedResource(useCallback(() => trabajoApi.job(id), [id]));
  const applicants = items ?? [];
  const shiftWhen = useShiftWhen();
  const salary = useSalary();
  // Solo los estados en los que hay alguien; el elegido no desaparece al quedarse vacío.
  const groups = APPLICANT_GROUPS.filter((group) => totals?.[group] || group === status);
  const everyone = Object.values(totals ?? {}).reduce((sum, count) => sum + count, 0);
  const reloadAll = async () => {
    await Promise.all([reload(), job.reload()]);
  };
  return (
    <Screen
      onRefresh={reloadAll}
      // Al cambiar de filtro, la oferta y los filtros siguen a la vista: solo espera la lista.
      failed={failed && !items && !totals}
      loading={!items && !failed && !totals}
      stale={failed && Boolean(items)}
      missing={missing}
      header={<ScreenHeader title={t('trabajo.applicantsTitle')} leading={<BackButton />} />}
    >
      {job.data ? (
        <View style={{ gap: space[1] }}>
          <Text variant="titleMd" accessibilityRole="header">
            {job.data.title}
          </Text>
          <Text variant="bodySm" tone="inkMuted">
            {[shiftWhen(job.data), salary(job.data.salary)].filter(Boolean).join(' · ')}
          </Text>
        </View>
      ) : null}
      {job.data ? <HiddenJob job={job.data} /> : null}
      {job.data && (items || totals) ? (
        <ManageJob
          job={job.data}
          hired={Boolean(totals?.contratada)}
          onChanged={() => void reloadAll()}
        />
      ) : null}
      {groups.length > 1 || status ? (
        <HorizontalRow role="radiogroup" label={t('trabajo.filterApplicants')}>
          <Chip
            label={t('trabajo.everyone', { count: everyone })}
            selected={!status}
            onPress={() => setStatus(undefined)}
          />
          {groups.map((group) => (
            <Chip
              key={group}
              label={t(`trabajo.group.${group}`, { count: totals![group] })}
              selected={status === group}
              onPress={() => setStatus(group)}
            />
          ))}
        </HorizontalRow>
      ) : null}
      {items && !applicants.length ? (
        <EmptyState
          icon="perfil"
          title={t(status ? 'trabajo.noneInGroup' : 'trabajo.noApplicants')}
          text={status ? undefined : t('trabajo.noApplicantsText')}
          action={
            status ? (
              <Button
                label={t('trabajo.showEveryone')}
                variant="secondary"
                onPress={() => setStatus(undefined)}
              />
            ) : undefined
          }
        />
      ) : null}
      {items || !totals ? null : failed ? <LoadError onRetry={reload} /> : <Loading />}
      {applicants.map((applicant) => (
        <ApplicantCard
          key={applicant.id}
          applicant={applicant}
          job={job.data}
          onChanged={() => void reload()}
        />
      ))}
      <LoadMore {...list} />
    </Screen>
  );
}
