import { STORY_STICKERS_MAX, type Sticker, type StoryAudience } from '@lumen/contracts';
import { Button, Chip, EmptyState, IconButton, ListItem, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { storiesApi } from './api';
import { leave } from './navigation';
import { pickPhotos, uploadPhoto, type LocalPhoto } from './photos';
import { STICKER_LABELS, StickerForm, stickerSummary, type StickerKind } from './Stickers';

const KINDS = Object.keys(STICKER_LABELS) as StickerKind[];
/** Solo una encuesta y una pregunta por historia. */
const SINGLE: StickerKind[] = ['encuesta', 'pregunta'];

/** Nueva historia: una foto, stickers y para quién (m-soc-historia-crear, SOC-08). */
export default function NewStory() {
  const { t } = useTranslation();
  const [photo, setPhoto] = useState<LocalPhoto | null>(null);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [editing, setEditing] = useState<StickerKind | null>(null);
  const [denied, setDenied] = useState(false);
  const pick = useAction(async () => {
    const picked = await pickPhotos(1);
    setDenied(picked === null);
    if (picked?.[0]) setPhoto(picked[0]);
  });
  const publish = useAction(async (audience: StoryAudience) => {
    if (!photo) return;
    const media = await uploadPhoto(photo);
    await storiesApi.create({ mediaId: media.id, audience, stickers });
    leave();
  });
  const disabled = (kind: StickerKind) =>
    stickers.length >= STORY_STICKERS_MAX ||
    (SINGLE.includes(kind) && stickers.some((s) => s.kind === kind));
  return (
    <Screen
      header={<ScreenHeader title={t('social.newStory')} leading={<BackButton />} />}
      footer={
        photo ? (
          <View style={{ gap: space[2] }}>
            {publish.error ? <Text tone="danger">{t('social.publishFailed')}</Text> : null}
            <Button
              label={t('social.shareBestFriends')}
              variant="secondary"
              block
              disabled={publish.busy}
              onPress={() => void publish.run('mejores-amigos')}
            />
            <Button
              label={t('social.yourStory')}
              block
              loading={publish.busy}
              onPress={() => void publish.run('todos')}
            />
          </View>
        ) : null
      }
    >
      {photo ? (
        <>
          <Image
            source={{ uri: photo.uri }}
            accessibilityLabel={t('social.yourStory')}
            style={{ width: '100%', aspectRatio: 9 / 16, maxHeight: 420, borderRadius: 16 }}
            resizeMode="cover"
          />
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: space[2] }}
          >
            {KINDS.map((kind) => (
              <Chip
                key={kind}
                label={t(STICKER_LABELS[kind])}
                selected={false}
                onPress={disabled(kind) ? undefined : () => setEditing(kind)}
              />
            ))}
          </ScrollView>
          <View>
            {stickers.map((sticker, i) => (
              <ListItem
                key={`${sticker.kind}-${i}`}
                title={stickerSummary(sticker)}
                subtitle={t(STICKER_LABELS[sticker.kind])}
                last={i === stickers.length - 1}
                trailing={
                  <IconButton
                    icon="cerrar"
                    label={t('social.removeSticker', { name: stickerSummary(sticker) })}
                    onPress={() => setStickers((list) => list.filter((_, j) => j !== i))}
                  />
                }
              />
            ))}
          </View>
        </>
      ) : (
        <EmptyState
          icon="galeria"
          title={t('social.pickStoryPhoto')}
          action={
            <Button
              label={t('social.pickPhotos')}
              variant="secondary"
              loading={pick.busy}
              onPress={() => void pick.run()}
            />
          }
        />
      )}
      {denied ? <Text tone="inkMuted">{t('social.photoPermission')}</Text> : null}
      {editing ? (
        <StickerForm
          kind={editing}
          onClose={() => setEditing(null)}
          onAdd={(sticker) => {
            setStickers((list) => [...list, sticker]);
            setEditing(null);
          }}
        />
      ) : null}
    </Screen>
  );
}
