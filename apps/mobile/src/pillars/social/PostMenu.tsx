import type { Post } from '@lumen/contracts';
import { Button, ListItem, Sheet, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { postsApi } from './api';

/** Más opciones: editar o borrar lo propio; compartir lo ajeno. */
export function PostMenu({
  post,
  onClose,
  onShare,
  onRemoved,
}: {
  post: Post;
  onClose: () => void;
  onShare: () => void;
  onRemoved?: () => void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  const remove = useAction(async () => {
    await postsApi.remove(post.id);
    onClose();
    onRemoved?.();
  });
  if (confirm) {
    return (
      <Sheet visible title={t('social.deletePost')} onClose={onClose}>
        <View style={{ gap: space[3] }}>
          <Text tone="inkMuted">{t('social.deletePostText')}</Text>
          {remove.error ? <Text tone="danger">{remove.error}</Text> : null}
          <Button
            label={t('social.deletePost')}
            variant="solid"
            block
            loading={remove.busy}
            onPress={() => void remove.run()}
          />
        </View>
      </Sheet>
    );
  }
  return (
    <Sheet visible title={t('social.more')} onClose={onClose}>
      <View>
        {post.own ? (
          <>
            <ListItem
              icon="editar"
              title={t('social.editPost')}
              onPress={() => {
                onClose();
                router.push({
                  pathname: '/social/editar-publicacion/[id]',
                  params: { id: post.id },
                });
              }}
            />
            <ListItem
              icon="papelera"
              title={t('social.deletePost')}
              last
              onPress={() => setConfirm(true)}
            />
          </>
        ) : (
          <ListItem icon="compartir" title={t('social.share')} last onPress={onShare} />
        )}
      </View>
    </Sheet>
  );
}
