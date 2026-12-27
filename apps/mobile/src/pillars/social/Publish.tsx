import { COLLABORATORS_MAX, type Music } from '@lumen/contracts';
import { Button, ListItem, Sheet, Text, space, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useStillOpen } from '@/shell/useStillOpen';
import { discoveryApi, postsApi } from './api';
import {
  clearDraft,
  forgetIfGone,
  setDraftTag,
  uploadOnce,
  usePostDraft,
  type VideoEdit,
} from './draft';
import { TAG_TARGETS } from './LumenTagLink';
import { uploadPhoto, uploadVideo, type LocalVideo } from './photos';
import { PeoplePicker } from './PeoplePicker';
import { emptyFields, PostForm, toBody } from './PostForm';
import { shiftCues } from './subtitles';

/** Sube el reel con su recorte, filtro, subtítulos y texto, y devuelve el id del vídeo. */
async function uploadReel(video: LocalVideo, edit: VideoEdit): Promise<string> {
  const trim = { filtro: edit.filter, inicio: edit.start, fin: edit.end };
  const id = await uploadOnce({ uri: video.uri, ...trim }, () => uploadVideo(video, trim));
  const subtitles = shiftCues(edit.subtitles, edit.start * 1000, edit.end * 1000);
  const overlay = edit.overlay.trim() || null;
  // Una sola vez: si el corte llegó al publicar, el vídeo ya está en su publicación y no se cambia.
  return uploadOnce({ id, subtitles, overlay }, async () => {
    await postsApi.videoDetails(id, { subtitles, overlay });
    return { id };
  });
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
  const { photos, video, edit, tag, ad } = usePostDraft();
  const [fields, setFields] = useState(emptyFields);
  const [progress, setProgress] = useState<string | null>(null);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const reel = video && edit;
  const described = reel
    ? [{ key: video.uri }]
    : photos.map(({ uri }) => ({
        key: uri,
        preview: <Image source={{ uri }} style={{ flex: 1 }} />,
      }));
  // Si se vuelve atrás mientras sube, no se publica a espaldas de quien lo ha dejado.
  const open = useStillOpen();
  const publish = useAction(async () => {
    const mediaIds: string[] = [];
    const alts: Record<string, string> = {};
    const add = (id: string, uri: string) => {
      mediaIds.push(id);
      if (fields.alts[uri]?.trim()) alts[id] = fields.alts[uri];
    };
    if (reel) {
      setProgress(t('social.processingVideo'));
      add(await uploadReel(video, edit).catch(forgetIfGone), video.uri);
    }
    for (const [i, photo] of photos.entries()) {
      if (!open.current) return;
      setProgress(t('social.uploading', { index: i + 1, total: photos.length }));
      add(await uploadOnce(photo, () => uploadPhoto(photo)), photo.uri);
    }
    if (!open.current) return;
    setProgress(t('social.publishing'));
    const post = await postsApi
      .create({
        mediaIds,
        alts,
        ...toBody({ ...fields, music: reel ? validMusic(edit.music) : null }),
        aiGenerated: fields.aiGenerated,
        lumenTag: tag && { kind: tag.kind, id: tag.id },
      })
      .catch(forgetIfGone);
    clearDraft();
    // Ya está publicada: si falla invitar, se dice en la publicación en vez de ofrecer repetirla.
    const invited = collaborators.length
      ? await discoveryApi.setCollaborators(post.id, collaborators).then(
          () => true,
          () => false,
        )
      : true;
    if (reel && ad) {
      router.dismissTo({ pathname: '/social/anuncios/[id]', params: { ...ad, reel: post.id } });
      return;
    }
    router.dismissTo('/social');
    router.push({
      pathname: '/social/publicacion/[id]',
      params: invited ? { id: post.id } : { id: post.id, sinInvitar: '1' },
    });
  });
  return (
    <Screen
      header={<ScreenHeader title={t('social.publish')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={publish.error ? t('social.publishFailed') : null} />
          <StatusText tone="inkMuted" message={publish.busy ? progress : null} />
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
      <PostForm fields={fields} onChange={setFields} media={described} />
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
        icon="perfil"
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
