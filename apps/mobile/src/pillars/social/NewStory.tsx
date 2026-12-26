import { STORY_STICKERS_MAX, type Sticker, type StoryAudience } from '@lumen/contracts';
import { Button, Chip, EmptyState, IconButton, ListItem, space, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { CreateModes } from './CreateModes';
import { CloseButton } from '@/shell/CloseButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useStillOpen } from '@/shell/useStillOpen';
import { storiesApi } from './api';
import { clearDraft, forgetIfGone, uploadOnce } from './draft';
import { leave } from './navigation';
import { pickPhotos, uploadPhoto, type LocalPhoto } from './photos';
import { STICKER_LABELS, StickerForm, stickerSummary, type StickerKind } from './Stickers';

const KINDS = Object.keys(STICKER_LABELS) as StickerKind[];
/** Alto máximo de la vista previa, para que se vean debajo las pegatinas. */
const PREVIEW_MAX_HEIGHT = 420;

/** Solo una encuesta y una pregunta por historia. */
const SINGLE: StickerKind[] = ['encuesta', 'pregunta'];

/** Nueva historia: una foto, stickers y para quién (m-soc-historia-crear, SOC-08). */
export default function NewStory() {
  const { t } = useTranslation();
  const [photo, setPhoto] = useState<LocalPhoto | null>(null);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [editing, setEditing] = useState<StickerKind | null>(null);
  const pick = useAction(async () => {
    const [picked] = await pickPhotos(1);
    if (picked) setPhoto(picked);
  });
  const open = useStillOpen();
  const publish = useAction(async (audience: StoryAudience) => {
    if (!photo) return;
    const mediaId = await uploadOnce(photo, () => uploadPhoto(photo));
    // Cerrar mientras sube es echarse atrás.
    if (!open.current) return;
    await storiesApi.create({ mediaId, audience, stickers }).catch(forgetIfGone);
    clearDraft();
    leave();
  });
  const disabled = (kind: StickerKind) =>
    stickers.length >= STORY_STICKERS_MAX ||
    (SINGLE.includes(kind) && stickers.some((s) => s.kind === kind));
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('social.newStory')}
          leading={<CloseButton to="/social" onClose={clearDraft} />}
        />
      }
      footer={
        photo ? (
          <View style={{ gap: space[2] }}>
            <StatusText message={publish.error ? t('social.publishFailed') : null} />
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
        ) : (
          // Sin foto elegida aún se puede cambiar a publicación o reel sin cerrar.
          <CreateModes active="story" />
        )
      }
    >
      {photo ? (
        <>
          <Image
            source={{ uri: photo.uri }}
            accessibilityLabel={t('social.yourStory')}
            style={{
              alignSelf: 'center',
              width: '100%',
              maxWidth: (PREVIEW_MAX_HEIGHT * 9) / 16,
              aspectRatio: 9 / 16,
              borderRadius: 16,
            }}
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
