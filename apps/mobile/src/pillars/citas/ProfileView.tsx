import type { DatingAnswer, DatingProfile, LikedItem } from '@lumen/contracts';
import { Badge, Button, Chip, IconButton, Text, radius, space, useTheme } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { i18n } from '@/shell/i18n';
import { CitasPhoto, VoiceAnswer } from './CitasMedia';

/** Su nombre, o @usuario si no lo tiene. Sin match el usuario no se sabe: «Alguien». */
export const nameOf = (profile: Pick<DatingProfile, 'displayName' | 'username'>) =>
  profile.displayName?.split(' ')[0] || profile.username || i18n.t('citas.someone');

export function AnswerCard({
  answer,
  brief,
  onLike,
}: {
  answer: DatingAnswer;
  /** Citada en una hoja: solo el principio, para que quepa lo demás. */
  brief?: boolean;
  onLike?: (item: LikedItem) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const prompt = t(`citas.prompts.${answer.prompt}`);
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
        {prompt}
      </Text>
      {answer.text ? (
        <Text variant="titleSm" numberOfLines={brief ? 3 : undefined}>
          {answer.text}
        </Text>
      ) : null}
      {answer.media?.kind === 'foto' ? (
        <CitasPhoto
          id={answer.media.id}
          label={prompt}
          style={{ width: brief ? 96 : '100%', aspectRatio: 4 / 5, borderRadius: radius.md }}
        />
      ) : null}
      {answer.media?.kind === 'voz' ? (
        <VoiceAnswer id={answer.media.id} durationMs={answer.media.durationMs ?? 0} />
      ) : null}
      {onLike ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Button
            label={t('citas.likeAnswer')}
            accessibilityLabel={t('citas.likeAnswerNamed', { prompt })}
            variant="secondary"
            small
            onPress={() => onLike({ kind: 'respuesta', prompt: answer.prompt })}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Perfil de Citas como lo ven los demás (m-cit-mi-perfil, m-cit-perfil-ajeno): fotos y respuestas
 * intercaladas, con nombre, edad, insignia, intención, ciudad, trabajo y distancia. Con `onLike`, cada
 * foto y cada respuesta tiene su «Me gusta» (CIT-06).
 */
export function ProfileView({
  profile,
  distanceKm,
  far,
  note,
  onLike,
}: {
  profile: DatingProfile;
  /** null: no se sabe, porque una de las dos personas no comparte su ubicación. */
  distanceKm?: number | null;
  /** Se sabe, y es más lejos que el último tramo. */
  far?: boolean;
  /** Lo que te ha dicho, debajo de quién es. */
  note?: ReactNode;
  onLike?: (item: LikedItem) => void;
}) {
  const { t } = useTranslation();
  const name = nameOf(profile);
  const photo = (id: string, n: number) => (
    <View key={id}>
      <CitasPhoto
        id={id}
        label={t('citas.photoOf', { n, total: profile.photos.length, name })}
        // Cuadrada: cabe entera sobre los botones fijos de abajo y deja ver que el perfil sigue.
        style={{ width: '100%', aspectRatio: 1, borderRadius: radius.lg }}
      />
      {onLike ? (
        <View style={{ position: 'absolute', bottom: space[2], right: space[2] }}>
          <IconButton
            icon="me-gusta"
            label={t('citas.likePhoto', { n })}
            filled
            onPress={() => onLike({ kind: 'foto', mediaId: id })}
          />
        </View>
      ) : null}
    </View>
  );
  const [first, ...rest] = profile.photos;
  return (
    <View style={{ gap: space[4] }}>
      <View style={{ gap: space[2] }}>
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}
        >
          <Text variant="titleLg" accessibilityRole="header" style={{ flexShrink: 1 }}>
            {t('citas.nameAge', { name, age: profile.age })}
          </Text>
          {profile.verified ? <Badge tone="verified" label={t('kyc.verified')} /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Chip label={t(`citas.intention.${profile.intention}`)} />
          {profile.city ? <Chip label={profile.city} /> : null}
          {profile.job ? <Chip label={profile.job} /> : null}
          {distanceKm === undefined ? null : (
            <Chip
              label={
                distanceKm
                  ? t('citas.away', { km: distanceKm })
                  : t(far ? 'citas.awayFar' : 'citas.awayUnknown')
              }
            />
          )}
        </View>
      </View>
      {note}
      {first ? photo(first, 1) : null}
      {profile.answers.map((answer, i) => (
        <View key={answer.prompt} style={{ gap: space[4] }}>
          <AnswerCard answer={answer} onLike={onLike} />
          {rest[i] ? photo(rest[i], i + 2) : null}
        </View>
      ))}
      {rest.slice(profile.answers.length).map((id, i) => photo(id, profile.answers.length + i + 2))}
    </View>
  );
}
