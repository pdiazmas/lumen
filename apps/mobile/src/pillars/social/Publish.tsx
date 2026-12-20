import type { Music } from '@lumen/contracts';
import { Button, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { setDraftPhotos, setDraftVideo, usePostDraft, type VideoEdit } from './draft';
import { uploadPhoto, uploadVideo, type LocalVideo } from './photos';
import { emptyFields, PostForm, toBody } from './PostForm';
import { shiftCues } from './subtitles';

/** Publicar: sube las fotos limpias y crea la publicación (m-soc-publicar, SOC-04, SOC-30). */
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

/** Publicar: sube las fotos o el reel y crea la publicación (m-soc-publicar, SOC-04, SOC-05). */
export default function Publish() {
  const { t } = useTranslation();
  const { photos, video, edit } = usePostDraft();
  const [fields, setFields] = useState(emptyFields);
  const [progress, setProgress] = useState<string | null>(null);
  const reel = video && edit;
  const publish = useAction(async () => {
    const mediaIds = [];
    if (reel) {
      setProgress(t('social.processingVideo'));
      mediaIds.push(await uploadReel(video, edit));
    }
    for (const [i, photo] of (reel ? [] : photos).entries()) {
      setProgress(t('social.uploading', { index: i + 1, total: photos.length }));
      mediaIds.push((await uploadPhoto(photo)).id);
    }
    const post = await postsApi.create({
      mediaIds,
      ...toBody({ ...fields, music: reel ? validMusic(edit.music) : null }),
      aiGenerated: fields.aiGenerated,
    });
    setDraftPhotos([]);
    setDraftVideo(null);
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
      <ScrollView horizontal contentContainerStyle={{ gap: space[2] }}>
        {photos.map((p) => (
          <Image
            key={p.uri}
            source={{ uri: p.uri }}
            style={{ width: 72, height: 72, borderRadius: 8 }}
          />
        ))}
      </ScrollView>
      <PostForm fields={fields} onChange={setFields} />
    </Screen>
  );
}
