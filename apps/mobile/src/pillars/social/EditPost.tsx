import type { Media, Post } from '@lumen/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { postsApi } from './api';
import { EditScreen } from '@/shell/EditScreen';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { leave } from './navigation';
import { MediaImage } from './MediaImage';
import { PhotoOrder } from './PhotoOrder';
import { PostForm, toBody, type PostFields } from './PostForm';

const initialFields = (post: Post): PostFields => ({
  caption: post.caption,
  location: post.location ?? '',
  hideLikes: post.hideLikes,
  aiGenerated: post.aiGenerated,
  music: post.music,
  alts: Object.fromEntries(post.media.map((m) => [m.id, m.alt ?? ''])),
});
const snapshot = (media: Media[], fields: PostFields) =>
  JSON.stringify([media.map((m) => m.id), fields]);

function Form({ post }: { post: Post }) {
  const { t } = useTranslation();
  const [media, setMedia] = useState(post.media);
  const [moving, setMoving] = useState<number | null>(null);
  const [fields, setFields] = useState<PostFields>(() => initialFields(post));
  // Lo que había al abrir, para apagar «Guardar» mientras no cambie nada.
  const [opened] = useState(() => snapshot(post.media, initialFields(post)));
  const save = useAction(async () => {
    await postsApi.update(post.id, {
      mediaIds: media.map((m) => m.id),
      alts: fields.alts,
      ...toBody(fields),
    });
    leave();
  });
  return (
    <EditScreen
      title={t('social.editPost')}
      save={save}
      changed={snapshot(media, fields) !== opened}
    >
      {media.length > 1 ? (
        <PhotoOrder<Media>
          items={media}
          keyOf={(m) => m.id}
          render={(m) => <MediaImage id={m.id} style={{ flex: 1 }} />}
          moving={moving}
          onMoving={setMoving}
          onChange={setMedia}
        />
      ) : null}
      <PostForm
        fields={fields}
        onChange={setFields}
        media={media.map((m) => ({
          key: m.id,
          preview: <MediaImage id={m.id} poster style={{ flex: 1 }} />,
        }))}
        editing
      />
    </EditScreen>
  );
}

/** Editar tras publicar: texto, ubicación, recuento y orden del carrusel (SOC-04). */
export default function EditPost() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(() => postsApi.get(id), [id]);
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useResource(load);
  // Editar solo es cosa de su autora: por un enlace se puede llegar a la de otra persona.
  if (data?.own) return <Form post={data} />;
  return (
    <Screen
      loading={!data && !failed}
      failed={failed && !missing}
      missing={missing || data !== null}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.editPost')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}
