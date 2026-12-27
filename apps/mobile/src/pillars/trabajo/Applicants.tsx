import {
  APPLICATION_NEXT,
  type Applicant,
  type ApplicationStatusUpdate,
  type Job,
} from '@lumen/contracts';
import {
  Badge,
  Button,
  Card,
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
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { dayFromToday } from '@/shell/calendarDay';
import { trabajoApi } from './api';
import { ApplicantProfile } from './ApplicantProfile';
import { CloseJob } from './CloseJob';
import { ContractSheet } from './ContractSheet';
import { HiddenJob } from './HiddenJob';
import { STATUS_TONE } from './texts';

type Next = ApplicationStatusUpdate['status'];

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
  const move = useAction(async (status: Next) => {
    await trabajoApi.setStatus(applicant.id, { status });
    announce(
      t('trabajo.said.moved', { name: profile.name, status: t(`trabajo.status.${status}`) }),
    );
    onChanged();
  });
  // De quien se descartó, el servidor solo manda el nombre y el titular.
  const discarded = applicant.status === 'descartada';
  const [discarding, setDiscarding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const latest = profile.experience[0];
  const [contracting, setContracting] = useState(false);
  const canContract = applicant.status === 'finalista' && !applicant.contracted && !applicant.own;
  // Con un contrato vivo solo cabe descartar; firmado, o si es la propia, no se decide nada.
  const moves =
    applicant.hired || applicant.own
      ? []
      : APPLICATION_NEXT[applicant.status].filter(
          (status) => status === 'descartada' || !applicant.contracted,
        );
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={profile.name}
          subtitle={profile.headline}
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
        {applicant.rating ? (
          <View style={{ flexDirection: 'row' }}>
            <Badge label={t('trabajo.rate.summary', applicant.rating)} icon="estrella" />
          </View>
        ) : null}
        {discarded ? null : (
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
        {profile.skills.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {profile.skills.map((skill) => (
              <Badge key={skill} label={skill} />
            ))}
          </View>
        ) : null}
        {expanded ? <ApplicantProfile profile={profile} /> : null}
        {discarded ? null : (
          <Button
            label={t(expanded ? 'trabajo.hideProfile' : 'trabajo.showProfile')}
            variant="ghost"
            small
            accessibilityLabel={
              expanded ? undefined : t('trabajo.showProfileOf', { name: profile.name })
            }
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
        {applicant.coverLetter ? <Text>{applicant.coverLetter}</Text> : null}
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
              onPress={() => setContracting(true)}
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
              label={t(`trabajo.moveTo.${status}`)}
              variant={status === 'descartada' ? 'ghost' : 'secondary'}
              small
              accessibilityLabel={t('trabajo.moveToFor', {
                action: t(`trabajo.moveTo.${status}`),
                name: profile.name,
              })}
              onPress={
                move.busy
                  ? undefined
                  : () => (status === 'descartada' ? setDiscarding(true) : void move.run(status))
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
            await trabajoApi.setStatus(applicant.id, { status: 'descartada' });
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
    { LIMIT_REACHED: 'trabajo.jobsLimit' },
  );
  const past = job.shiftDate !== null && job.shiftDate < dayFromToday(0);
  if (job.underReview || job.removed || (!job.open && past)) return null;
  return (
    <View style={{ gap: space[3] }}>
      {job.open && hired ? (
        <SecurityAlert
          tone="info"
          title={t('trabajo.alreadyHired')}
          text={t('trabajo.alreadyHiredText')}
        />
      ) : null}
      <StatusText message={reopen.error} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {job.open ? (
          <>
            <Button
              label={t('trabajo.editJob')}
              variant="secondary"
              small
              onPress={() =>
                router.push({
                  pathname: '/trabajo/empresas/[id]/publicar',
                  params: { id: job.company.id, oferta: job.id },
                })
              }
            />
            <Button
              label={t('trabajo.closeOffer')}
              variant="ghost"
              small
              onPress={() => setClosing(true)}
            />
          </>
        ) : (
          <Button
            label={t('trabajo.reopen')}
            variant="secondary"
            small
            loading={reopen.busy}
            onPress={() => void reopen.run()}
          />
        )}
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
  const list = useFocusedList(
    useCallback(
      async (after?: string) => {
        const page = await trabajoApi.applicants(id, after);
        return { items: page.applicants, next: page.next };
      },
      [id],
    ),
  );
  const { items, failed, missing, reload } = list;
  // La oferta dice si es un turno suelto: de eso dependen las horas y el día del contrato.
  const job = useFocusedResource(useCallback(() => trabajoApi.job(id), [id]));
  const applicants = items ?? [];
  const reloadAll = async () => {
    await Promise.all([reload(), job.reload()]);
  };
  return (
    <Screen
      onRefresh={reloadAll}
      failed={failed && !items}
      loading={!items && !failed}
      missing={missing}
      header={<ScreenHeader title={t('trabajo.applicantsTitle')} leading={<BackButton />} />}
    >
      {job.data ? (
        <Text variant="titleMd" accessibilityRole="header">
          {job.data.title}
        </Text>
      ) : null}
      {job.data ? <HiddenJob job={job.data} /> : null}
      {job.data && items ? (
        <ManageJob
          job={job.data}
          hired={applicants.some((applicant) => applicant.hired)}
          onChanged={() => void reloadAll()}
        />
      ) : null}
      {items && !applicants.length ? (
        <EmptyState
          icon="perfil"
          title={t('trabajo.noApplicants')}
          text={t('trabajo.noApplicantsText')}
        />
      ) : null}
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
