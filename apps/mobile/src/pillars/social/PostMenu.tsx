import type { Post } from '@lumen/contracts';
import { ListItem, Sheet } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { postsApi } from './api';
import { ConfirmSheet } from './ConfirmSheet';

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
  if (confirm) {
    return (
      <ConfirmSheet
        title={t('social.deletePost')}
        text={t('social.deletePostText')}
        onClose={onClose}
        onConfirm={async () => {
          await postsApi.remove(post.id);
          onClose();
          onRemoved?.();
        }}
      />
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
