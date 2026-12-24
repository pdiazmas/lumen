import { LUMEN_TAG_KINDS, POST_MEDIA_MAX } from '@lumen/contracts';
import { Button, EmptyState, IconButton } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image } from 'react-native';
import { useAction } from '@/api/useAction';
import { CreateModes } from './CreateModes';
import { CloseButton } from '@/shell/CloseButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { clearDraft, setDraftPhotos, setDraftTag, usePostDraft } from './draft';
import { PhotoOrder } from './PhotoOrder';
import { pickPhotos, type LocalPhoto } from './photos';

/** Nueva publicación: elegir fotos y ordenar el carrusel (m-soc-crear, m-soc-editar-foto, SOC-04). */
export default function Create() {
  const { t } = useTranslation();
  const photos = usePostDraft((s) => s.photos);
  const { etiqueta, etiquetaId, etiquetaNombre } = useLocalSearchParams<{
    etiqueta?: string;
    etiquetaId?: string;
    etiquetaNombre?: string;
  }>();
  useEffect(() => {
    const kind = LUMEN_TAG_KINDS.find((k) => k === etiqueta);
    if (kind && etiquetaId) setDraftTag({ kind, id: etiquetaId, label: etiquetaNombre ?? '' });
  }, [etiqueta, etiquetaId, etiquetaNombre]);
  const [moving, setMoving] = useState<number | null>(null);
  const add = useAction(async () => {
    const picked = await pickPhotos(POST_MEDIA_MAX - photos.length);
    if (picked.length) setDraftPhotos([...photos, ...picked].slice(0, POST_MEDIA_MAX));
  });
  const removeAt = (index: number) => setDraftPhotos(photos.filter((_, i) => i !== index));
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('social.newPost')}
          leading={<CloseButton to="/social" onClose={clearDraft} />}
          actions={
            <>
              {photos.length < POST_MEDIA_MAX ? (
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
              ) : null}
              <Button
                label={t('social.next')}
                centered
                small
                variant="ghost"
                disabled={!photos.length}
                onPress={() => router.push('/social/publicar')}
              />
            </>
          }
        />
      }
      footer={<CreateModes active="post" />}
    >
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
    </Screen>
  );
}
