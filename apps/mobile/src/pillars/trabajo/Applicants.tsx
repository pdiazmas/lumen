import {
  CONTRACT_TERMS_MAX,
  ContractOfferSchema,
  type Applicant,
  type ApplicationStatusUpdate,
} from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Sheet, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { CardHeading } from '@/shell/CardHeading';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { isoDay, maskDay } from '@/shell/masks';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { STATUS_TONE } from './texts';

type Next = ApplicationStatusUpdate['status'];

/** A qué estados puede pasar una candidatura desde el suyo; descartada es final. */
const NEXT: Record<Applicant['status'], Next[]> = {
  enviada: ['en-proceso', 'descartada'],
  vista: ['en-proceso', 'descartada'],
  'en-proceso': ['finalista', 'descartada'],
  finalista: ['descartada'],
  descartada: [],
};

/**
 * Enviar el contrato a una persona finalista (TRA-26). El sueldo y el convenio salen de la oferta;
 * aquí solo se pone cuándo empieza, las horas si es un turno suelto y lo que haya que añadir.
 */
function ContractSheet({
  applicant,
  shift,
  onDone,
  onClose,
}: {
  applicant: Applicant;
  shift: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [startsOn, setStartsOn] = useState('');
  const [hours, setHours] = useState('');
  const [terms, setTerms] = useState('');
  const body = ContractOfferSchema.safeParse({
    startsOn: isoDay(startsOn),
    hours: shift ? Number(hours) : null,
    terms,
  });
  const send = useAction(async () => {
    if (!body.success) return;
    await trabajoApi.offerContract(applicant.id, body.data);
    onDone();
  });
  return (
    <Sheet
      visible
      title={t('trabajo.deal.sendTo', { name: applicant.profile.name })}
      onClose={onClose}
    >
      <Text tone="inkMuted">{t('trabajo.deal.sendText')}</Text>
      <TextField
        label={t('trabajo.deal.starts')}
        help={t('trabajo.deal.startsHelp')}
        value={startsOn}
        onChangeText={(text) => setStartsOn(maskDay(text))}
        keyboardType="number-pad"
        maxLength={10}
      />
      {shift ? (
        <TextField
          label={t('trabajo.deal.hours')}
          value={hours}
          onChangeText={setHours}
          keyboardType="number-pad"
          maxLength={2}
        />
      ) : null}
      <TextField
        label={t('trabajo.deal.terms')}
        help={t('common.optional')}
        value={terms}
        onChangeText={setTerms}
        maxLength={CONTRACT_TERMS_MAX}
        multiline
      />
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
      <Button
        label={t('trabajo.deal.send')}
        variant="primary"
        block
        loading={send.busy}
        onPress={body.success ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}

function ApplicantCard({
  applicant,
  shift,
  onChanged,
}: {
  applicant: Applicant;
  shift: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { profile } = applicant;
  const move = useAction(async (status: Next) => {
    await trabajoApi.setStatus(applicant.id, { status });
    onChanged();
  });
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
            <Badge
              label={t(`trabajo.status.${applicant.status}`)}
              tone={STATUS_TONE[applicant.status]}
            />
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
        {applicant.answers.map((entry) => (
          <View key={entry.question}>
            <Text variant="label" tone="inkMuted">
              {entry.question}
            </Text>
            <Text>{entry.answer}</Text>
          </View>
        ))}
        {applicant.coverLetter ? <Text>{applicant.coverLetter}</Text> : null}
        {move.error ? <Text tone="danger">{move.error}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {canContract ? (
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
          {applicant.contracted ? <Badge label={t('trabajo.deal.sent')} tone="success" /> : null}
          {NEXT[applicant.status].map((status) => (
            <Button
              key={status}
              label={t(`trabajo.moveTo.${status}`)}
              variant={status === 'descartada' ? 'ghost' : 'secondary'}
              small
              accessibilityLabel={t('trabajo.moveToFor', {
                action: t(`trabajo.moveTo.${status}`),
                name: profile.name,
              })}
              onPress={move.busy ? undefined : () => void move.run(status)}
            />
          ))}
        </View>
      </View>
      {contracting ? (
        <ContractSheet
          applicant={applicant}
          shift={shift}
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
  // La oferta dice si es un turno suelto: de eso depende que el contrato pida las horas.
  const job = useResource(useCallback(() => trabajoApi.job(id), [id]));
  const shift = job.data?.contract === 'turno';
  const applicants = data?.applicants ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={t('trabajo.applicantsTitle')} leading={<BackButton />} />}
    >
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
          shift={shift}
          onChanged={() => void reload()}
        />
      ))}
    </Screen>
  );
}
