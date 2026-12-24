import { Button, EmptyState, Text } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { CommentBox, CommentList, useComments } from './Comments';
import { leave } from './navigation';
import { PostCard } from './PostCard';
import { useFocusedResource } from '@/api/useFocusedResource';

/** Publicación con sus comentarios (m-soc-publicacion, SOC-17). */
export default function PostDetail() {
  const { t } = useTranslation();
  // Desde un aviso de comentario se abre abajo, donde está el último (van de más antiguo a más nuevo).
  const {
    id = '',
    comentarios,
    sinInvitar,
  } = useLocalSearchParams<{ id: string; comentarios?: string; sinInvitar?: string }>();
  const load = useCallback(() => postsApi.get(id), [id]);
  const { data: post, failed, missing, reload } = useFocusedResource(load);
  const reloadPost = useCallback(() => void reload(), [reload]);
  const comments = useComments(id, reloadPost);
  return (
    <Screen
      followEnd={comentarios === '1'}
      header={<ScreenHeader title={t('social.postTitle')} leading={<BackButton />} />}
      footer={post ? <CommentBox postId={id} onSent={comments.changed} /> : null}
    >
      {failed && !post ? (
        missing ? (
          <EmptyState icon="galeria" title={t('social.postGone')} />
        ) : (
          <EmptyState
            icon="sin-conexion"
            title={t('social.loadFailed')}
            action={
              <Button label={t('common.retry')} variant="secondary" onPress={() => void reload()} />
            }
          />
        )
      ) : null}
      {post ? (
        <>
          {sinInvitar ? <Text tone="danger">{t('social.inviteFailed')}</Text> : null}
          <PostCard post={post} inDetail onRemoved={leave} />
          <CommentList count={post.comments} comments={comments} />
        </>
      ) : null}
    </Screen>
  );
}
