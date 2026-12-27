import {
  APPLICATION_NEXT,
  type Applicant,
  type ApplicationStatusUpdate,
  type Job,
} from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { CardHeading } from '@/shell/CardHeading';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { ApplicantProfile } from './ApplicantProfile';
import { ContractSheet } from './ContractSheet';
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
    onChanged();
  });
  const [discarding, setDiscarding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const latest = profile.experience[0];
  const [contracting, setContracting] = useState(false);
  const canContract = applicant.status === 'finalista' && !applicant.contracted;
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
        <Text variant="bodySm" tone="inkMuted">
          {[
            t(`trabajo.province.${profile.province}`),
            t(`trabajo.available.${profile.availability}`),
            latest ? `${latest.role}, ${latest.company}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {profile.skills.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {profile.skills.map((skill) => (
              <Badge key={skill} label={skill} />
            ))}
          </View>
        ) : null}
        {expanded ? <ApplicantProfile profile={profile} /> : null}
        <Button
          label={t(expanded ? 'trabajo.hideProfile' : 'trabajo.showProfile')}
          variant="ghost"
          small
          accessibilityLabel={
            expanded ? undefined : t('trabajo.showProfileOf', { name: profile.name })
          }
          onPress={() => setExpanded(!expanded)}
        />
        {applicant.answers.map((entry, i) => (
          <View key={`${i}:${entry.question}`}>
            <Text variant="label" tone="inkMuted">
              {entry.question}
            </Text>
            <Text>{entry.answer}</Text>
          </View>
        ))}
        {applicant.coverLetter ? <Text>{applicant.coverLetter}</Text> : null}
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
          {(applicant.hired ? [] : APPLICATION_NEXT[applicant.status]).map((status) => (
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
      {contracting && job ? (
        <ContractSheet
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

/** Candidatos de una oferta (m-emp-candidatos; TRA-12, TRA-15): perfil, respuestas y estado. */
export default function Applicants() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => trabajoApi.applicants(id), [id]),
  );
  // La oferta dice si es un turno suelto: de eso dependen las horas y el día del contrato.
  const job = useResource(useCallback(() => trabajoApi.job(id), [id]));
  const applicants = data?.applicants ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={t('trabajo.applicantsTitle')} leading={<BackButton />} />}
    >
      {job.data ? (
        <Text variant="titleMd" accessibilityRole="header">
          {job.data.title}
        </Text>
      ) : null}
      {data && !applicants.length ? (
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
    </Screen>
  );
}
