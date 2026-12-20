import type { DatingAnswer, DatingProfile } from '@lumen/contracts';
import { Badge, Chip, Text, radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CitasPhoto, VoiceAnswer } from './CitasMedia';

/** Nombre visible, o @usuario si no hay. */
export const nameOf = (profile: Pick<DatingProfile, 'displayName' | 'username'>) =>
  profile.displayName?.split(' ')[0] ?? profile.username;

function AnswerCard({ answer }: { answer: DatingAnswer }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View
      style={{
        gap: space[2],
        padding: space[4],
        borderRadius: radius.lg,
        backgroundColor: colors.surface2,
      }}
    >
      <Text variant="bodySm" tone="inkMuted">
        {t(`citas.prompts.${answer.prompt}`)}
      </Text>
      {answer.text ? <Text variant="titleSm">{answer.text}</Text> : null}
      {answer.media?.kind === 'foto' ? (
        <CitasPhoto
          id={answer.media.id}
          label={t(`citas.prompts.${answer.prompt}`)}
          style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: radius.md }}
        />
      ) : null}
      {answer.media?.kind === 'voz' ? (
        <VoiceAnswer id={answer.media.id} durationMs={answer.media.durationMs ?? 0} />
      ) : null}
    </View>
  );
}

/**
 * Perfil de Citas como lo ven los demás (m-cit-mi-perfil, m-cit-perfil-ajeno): fotos y respuestas
 * intercaladas, con nombre, edad, insignia, intención, ciudad y trabajo.
 */
export function ProfileView({ profile }: { profile: DatingProfile }) {
  const { t } = useTranslation();
  const name = nameOf(profile);
  const photo = (id: string, n: number) => (
    <CitasPhoto
      key={id}
      id={id}
      label={t('citas.photo', { n })}
      style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: radius.lg }}
    />
  );
  const [first, ...rest] = profile.photos;
  return (
    <View style={{ gap: space[4] }}>
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Text variant="titleLg">{t('citas.nameAge', { name, age: profile.age })}</Text>
          {profile.verified ? <Badge tone="verified" label={t('kyc.verified')} /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Chip label={t(`citas.intention.${profile.intention}`)} />
          {profile.city ? <Chip label={profile.city} /> : null}
          {profile.job ? <Chip label={profile.job} /> : null}
        </View>
      </View>
      {first ? photo(first, 1) : null}
      {profile.answers.map((answer, i) => (
        <View key={answer.prompt} style={{ gap: space[4] }}>
          <AnswerCard answer={answer} />
          {rest[i] ? photo(rest[i], i + 2) : null}
        </View>
      ))}
      {rest.slice(profile.answers.length).map((id, i) => photo(id, profile.answers.length + i + 2))}
    </View>
  );
}
