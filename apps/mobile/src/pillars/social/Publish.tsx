import { Button, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { setDraftPhotos, usePostDraft } from './draft';
import { uploadPhoto } from './photos';
import { emptyFields, PostForm, toBody } from './PostForm';

/** Publicar: sube las fotos limpias y crea la publicación (m-soc-publicar, SOC-04, SOC-30). */
export default function Publish() {
  const { t } = useTranslation();
  const photos = usePostDraft((s) => s.photos);
  const [fields, setFields] = useState(emptyFields);
  const [progress, setProgress] = useState<string | null>(null);
  const publish = useAction(async () => {
    const mediaIds = [];
    for (const [i, photo] of photos.entries()) {
      setProgress(t('social.uploading', { index: i + 1, total: photos.length }));
      mediaIds.push((await uploadPhoto(photo)).id);
    }
    const post = await postsApi.create({
      mediaIds,
      ...toBody(fields),
      aiGenerated: fields.aiGenerated,
    });
    setDraftPhotos([]);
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
            disabled={!photos.length}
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
