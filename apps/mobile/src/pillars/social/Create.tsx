import { POST_MEDIA_MAX } from '@lumen/contracts';
import { Button, EmptyState, IconButton, ModeSwitcher, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { setDraftPhotos, usePostDraft } from './draft';
import { PhotoOrder } from './PhotoOrder';
import { pickPhotos, type LocalPhoto } from './photos';

/** Nueva publicación: elegir fotos y ordenar el carrusel (m-soc-crear, m-soc-editar-foto, SOC-04). */
export default function Create() {
  const { t } = useTranslation();
  const photos = usePostDraft((s) => s.photos);
  const [moving, setMoving] = useState<number | null>(null);
  const [denied, setDenied] = useState(false);
  const add = useAction(async () => {
    const picked = await pickPhotos(POST_MEDIA_MAX - photos.length);
    setDenied(picked === null);
    if (picked?.length) setDraftPhotos([...photos, ...picked].slice(0, POST_MEDIA_MAX));
  });
  const removeAt = (index: number) => setDraftPhotos(photos.filter((_, i) => i !== index));
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('social.newPost')}
          leading={<BackButton />}
          actions={
            photos.length < POST_MEDIA_MAX ? (
              <>
                <IconButton
                  icon="camara"
                  label={t('social.camera')}
                  onPress={() => router.push('/social/camara')}
                />
                {/* Sin fotos, el botón del centro ya las elige. */}
                {photos.length ? (
                  <IconButton
                    icon="anadir"
                    label={t('social.addPhoto')}
                    onPress={() => void add.run()}
                  />
                ) : null}
              </>
            ) : null
          }
        />
      }
      footer={
        <Button
          label={t('social.next')}
          block
          disabled={!photos.length}
          onPress={() => router.push('/social/publicar')}
        />
      }
    >
      <ModeSwitcher
        modes={[
          { key: 'post', label: t('social.modePost') },
          { key: 'story', label: t('social.modeStory') },
          { key: 'reel', label: t('social.modeReel') },
        ]}
        active="post"
        onChange={(mode) => {
          if (mode === 'story') router.replace('/social/nueva-historia');
          if (mode === 'reel') router.replace('/social/camara');
        }}
      />
      {photos.length ? (
        <>
          <PhotoOrder<LocalPhoto>
            items={photos}
            keyOf={(p) => p.uri}
            render={(p) => <Image source={{ uri: p.uri }} style={{ flex: 1 }} />}
            moving={moving}
            onMoving={setMoving}
            onChange={setDraftPhotos}
          />
          {moving !== null ? (
            <Button
              label={t('social.removePhoto')}
              variant="secondary"
              small
              onPress={() => {
                removeAt(moving);
                setMoving(null);
              }}
            />
          ) : null}
        </>
      ) : (
        <EmptyState
          icon="galeria"
          title={t('social.carouselTitle')}
          text={t('social.pickPhotosText')}
          action={
            <Button
              label={t('social.pickPhotos')}
              variant="secondary"
              loading={add.busy}
              onPress={() => void add.run()}
            />
          }
        />
      )}
      {denied ? <Text tone="inkMuted">{t('social.photoPermission')}</Text> : null}
    </Screen>
  );
}
