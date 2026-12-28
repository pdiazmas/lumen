import { POST_MEDIA_MAX, VIDEO_MAX_SECONDS, type Filter } from '@lumen/contracts';
import { Button, EmptyState, IconButton, ModeSwitcher, Text, space, StatusText } from '@lumen/ui';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { askPermission } from '@/shell/permission';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useStillOpen } from '@/shell/useStillOpen';
import { setDraftPhotos, setDraftVideo, setVideoEdit, usePostDraft } from './draft';
import { FilterChips, FilterPreview } from './FilterChips';
import { pickPhotos, pickVideo } from './photos';

type Mode = 'foto' | 'reel';

/** Cámara propia con filtros (m-soc-camara, SOC-31): foto para el carrusel o vídeo para un reel. */
export default function Camera() {
  const { t } = useTranslation();
  const camera = useRef<CameraView>(null);
  const [camPermission, requestCam] = useCameraPermissions();
  const [micPermission, requestMic] = useMicrophonePermissions();
  const { modo } = useLocalSearchParams<{ modo?: string }>();
  const [mode, setMode] = useState<Mode>(modo === 'reel' ? 'reel' : 'foto');
  const [filter, setFilter] = useState<Filter>('normal');
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [recording, setRecording] = useState(false);
  const photos = usePostDraft((s) => s.photos);
  // Salir a mitad de una toma o de elegir es echarse atrás: lo ya preparado no se toca.
  const open = useStillOpen();

  const toEditor = (video: { uri: string; durationMs: number }) => {
    setDraftVideo(video);
    setVideoEdit({ filter });
    router.replace('/social/editor-video');
  };
  const capture = useAction(async () => {
    if (mode === 'foto') {
      const shot = await camera.current?.takePictureAsync({ exif: false, quality: 1 });
      if (!shot || !open.current) return;
      setDraftPhotos([
        ...photos,
        { uri: shot.uri, width: shot.width, height: shot.height, filter },
      ]);
      router.dismissTo('/social/crear');
      return;
    }
    if (!micPermission?.granted && !(await askPermission(requestMic, micPermission))) return;
    setRecording(true);
    const started = Date.now();
    try {
      const clip = await camera.current?.recordAsync({ maxDuration: VIDEO_MAX_SECONDS });
      if (clip && open.current) toEditor({ uri: clip.uri, durationMs: Date.now() - started });
    } finally {
      setRecording(false);
    }
  });
  const gallery = useAction(async () => {
    if (mode === 'reel') {
      const video = await pickVideo();
      if (video && open.current) toEditor(video);
      return;
    }
    const picked = await pickPhotos(POST_MEDIA_MAX - photos.length);
    if (picked.length && open.current) {
      setDraftPhotos([...photos, ...picked.map((p) => ({ ...p, filter }))]);
      router.dismissTo('/social/crear');
    }
  });

  const failure =
    capture.error || gallery.error ? (
      <Text tone="danger" align="center">
        {t('social.cameraFailed')}
      </Text>
    ) : null;
  const header = <ScreenHeader title={t('social.camera')} leading={<BackButton />} />;
  if (!camPermission?.granted) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="camara"
          title={t('social.cameraPermission')}
          action={
            <View style={{ gap: space[2] }}>
              <Button
                label={t('social.allowCamera')}
                variant="secondary"
                onPress={() => void askPermission(requestCam, camPermission)}
              />
              <Button
                label={t('social.fromGallery')}
                variant="ghost"
                onPress={() => void gallery.run()}
              />
            </View>
          }
        />
        {failure}
      </Screen>
    );
  }
  return (
    <Screen header={header}>
      <View style={{ aspectRatio: 9 / 16, maxHeight: 520, borderRadius: 16, overflow: 'hidden' }}>
        <CameraView
          ref={camera}
          facing={facing}
          mode={mode === 'foto' ? 'picture' : 'video'}
          style={{ flex: 1 }}
        />
        <FilterPreview filter={filter} />
      </View>
      <FilterChips value={filter} onChange={setFilter} />
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: space[3],
        }}
      >
        <IconButton
          icon="galeria"
          label={t('social.gallery')}
          disabled={recording}
          onPress={() => void gallery.run()}
        />
        <IconButton
          icon={recording ? 'pausa' : mode === 'foto' ? 'camara' : 'video'}
          label={t(
            recording
              ? 'social.stopRecording'
              : mode === 'foto'
                ? 'social.capture'
                : 'social.record',
          )}
          active={recording}
          // Parar no pasa por la acción de grabar, que sigue en curso hasta que el vídeo se cierra.
          onPress={() => (recording ? camera.current?.stopRecording() : void capture.run())}
        />
        <IconButton
          icon="girar"
          label={t('social.flipCamera')}
          disabled={recording}
          onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
        />
      </View>
      {failure}
      <StatusText
        tone="inkMuted"
        align="center"
        message={recording ? t('social.recording') : null}
      />
      <ModeSwitcher
        modes={[
          { key: 'foto', label: t('social.modePhoto') },
          { key: 'reel', label: t('social.modeReel') },
        ]}
        active={mode}
        onChange={(key) => !recording && setMode(key as Mode)}
      />
    </Screen>
  );
}
