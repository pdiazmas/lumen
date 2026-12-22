import type { Applicant, ApplicationStatusUpdate } from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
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

function ApplicantCard({ applicant, onChanged }: { applicant: Applicant; onChanged: () => void }) {
  const { t } = useTranslation();
  const { profile } = applicant;
  const move = useAction(async (status: Next) => {
    await trabajoApi.setStatus(applicant.id, { status });
    onChanged();
  });
  const latest = profile.experience[0];
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[2] }}>
          <View style={{ flex: 1, gap: space[1] }}>
            <Text variant="titleMd">{profile.name}</Text>
            <Text variant="bodySm" tone="inkMuted">
              {profile.headline}
            </Text>
          </View>
          <Badge
            label={t(`trabajo.status.${applicant.status}`)}
            tone={STATUS_TONE[applicant.status]}
          />
        </View>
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
    </Card>
  );
}

/** Candidatos de una oferta (m-emp-candidatos; TRA-12, TRA-15): perfil, respuestas y estado. */
export default function Applicants() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, reload } = useFocusedResource(
    useCallback(() => trabajoApi.applicants(id), [id]),
  );
  const applicants = data?.applicants ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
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
        <ApplicantCard key={applicant.id} applicant={applicant} onChanged={() => void reload()} />
      ))}
    </Screen>
  );
}
