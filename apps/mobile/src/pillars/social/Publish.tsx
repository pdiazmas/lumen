import { COLLABORATORS_MAX, type Music } from '@lumen/contracts';
import { Button, ListItem, Sheet, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { discoveryApi, postsApi } from './api';
import { setDraftPhotos, setDraftTag, setDraftVideo, usePostDraft, type VideoEdit } from './draft';
import { TAG_TARGETS } from './LumenTagLink';
import { uploadPhoto, uploadVideo, type LocalVideo } from './photos';
import { PeoplePicker } from './PeoplePicker';
import { emptyFields, PostForm, toBody } from './PostForm';
import { shiftCues } from './subtitles';

/** Sube el reel con su recorte, filtro, subtítulos y texto, y devuelve el id del vídeo. */
async function uploadReel(video: LocalVideo, edit: VideoEdit): Promise<string> {
  const media = await uploadVideo(video, {
    filtro: edit.filter,
    inicio: edit.start,
    fin: edit.end,
  });
  const subtitles = shiftCues(edit.subtitles, edit.start * 1000, edit.end * 1000);
  const overlay = edit.overlay.trim() || null;
  if (subtitles.length || overlay) await postsApi.videoDetails(media.id, { subtitles, overlay });
  return media.id;
}

/** Solo se guarda la música con título y artista. */
const validMusic = (music: Music | null) =>
  music && music.title.trim() && music.artist.trim()
    ? { title: music.title.trim(), artist: music.artist.trim() }
    : null;

/**
 * Publicar: sube las fotos o el reel, crea la publicación e invita a los coautores (m-soc-publicar,
 * SOC-04, SOC-05, SOC-16).
 */
export default function Publish() {
  const { t } = useTranslation();
  const { photos, video, edit, tag } = usePostDraft();
  const [fields, setFields] = useState(emptyFields);
  const [progress, setProgress] = useState<string | null>(null);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const reel = video && edit;
  // Lo ya hecho se recuerda: si falla un paso, reintentar no vuelve a subir ni publica dos veces.
  const done = useRef<{ mediaIds: string[]; postId: string | null }>({
    mediaIds: [],
    postId: null,
  });
  const publish = useAction(async () => {
    const { mediaIds } = done.current;
    if (reel && !mediaIds.length) {
      setProgress(t('social.processingVideo'));
      mediaIds.push(await uploadReel(video, edit));
    }
    for (const [i, photo] of (reel ? [] : photos).entries()) {
      if (i < mediaIds.length) continue;
      setProgress(t('social.uploading', { index: i + 1, total: photos.length }));
      mediaIds.push((await uploadPhoto(photo)).id);
    }
    done.current.postId ??= (
      await postsApi.create({
        mediaIds,
        ...toBody({ ...fields, music: reel ? validMusic(edit.music) : null }),
        aiGenerated: fields.aiGenerated,
        lumenTag: tag && { kind: tag.kind, id: tag.id },
      })
    ).id;
    const post = { id: done.current.postId };
    if (collaborators.length) await discoveryApi.setCollaborators(post.id, collaborators);
    setDraftPhotos([]);
    setDraftVideo(null);
    setDraftTag(null);
    router.dismissTo('/social');
    router.push({ pathname: '/social/publicacion/[id]', params: { id: post.id } });
  });
  return (
    <Screen
      header={<ScreenHeader title={t('social.publish')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {publish.error ? <Text tone="danger">{t('social.publishFailed')}</Text> : null}
          {publish.busy && progress ? (
            <Text tone="inkMuted" accessibilityLiveRegion="polite">
              {progress}
            </Text>
          ) : null}
          <Button
            label={t('social.share')}
            block
            loading={publish.busy}
            disabled={!photos.length && !reel}
            onPress={() => void publish.run()}
          />
        </View>
      }
    >
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space[2] }}
      >
        {photos.map((p) => (
          <Image
            key={p.uri}
            source={{ uri: p.uri }}
            style={{ width: 72, height: 72, borderRadius: 8 }}
          />
        ))}
      </ScrollView>
      <PostForm fields={fields} onChange={setFields} />
      {tag ? (
        <ListItem
          icon={TAG_TARGETS[tag.kind].icon}
          title={tag.label}
          subtitle={t(`social.lumenTag.${tag.kind}`)}
          trailing={
            <Button
              label={t('social.lumenTag.remove')}
              variant="ghost"
              small
              onPress={() => setDraftTag(null)}
            />
          }
        />
      ) : null}
      <ListItem
        icon="social"
        title={t('social.collaborators')}
        subtitle={t('social.collaboratorsHelp')}
        trailing={
          collaborators.length ? (
            <Text variant="bodySm" tone="inkMuted">
              {String(collaborators.length)}
            </Text>
          ) : undefined
        }
        chevron
        last
        onPress={() => setPicking(true)}
      />
      {picking ? (
        <Sheet visible title={t('social.collaborators')} onClose={() => setPicking(false)}>
          <View style={{ gap: space[3] }}>
            <PeoplePicker
              selected={collaborators}
              onChange={setCollaborators}
              max={COLLABORATORS_MAX}
            />
            <Text variant="bodySm" tone="inkMuted">
              {t('social.collaboratorsMax', { count: COLLABORATORS_MAX })}
            </Text>
            <Button label={t('social.done')} block onPress={() => setPicking(false)} />
          </View>
        </Sheet>
      ) : null}
    </Screen>
  );
}
