import type { Post } from '@lumen/contracts';
import { ListItem, Sheet, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSession } from '@/state/session';
import { markDeleted } from './deletedPosts';
import { discoveryApi, postsApi } from './api';
import { useAction } from '@/api/useAction';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ReportSheet } from './ReportSheet';

/**
 * Más opciones: editar, archivar o borrar lo propio (SOC-33); compartir o denunciar lo ajeno
 * (SOC-24), y dejar de ser coautora (SOC-16).
 */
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
  const me = useSession((s) => s.account?.id ?? '');
  const [confirm, setConfirm] = useState(false);
  const [report, setReport] = useState(false);
  const collaborator = post.collaborators.some((c) => c.accountId === me);
  const after = (action: () => Promise<unknown>) => async () => {
    await action();
    onClose();
    onRemoved?.();
  };
  const change = useAction((action: () => Promise<unknown>) => after(action)());
  const run = (action: () => Promise<unknown>) => void change.run(action);
  if (report) {
    return <ReportSheet target={{ kind: 'publicacion', targetId: post.id }} onClose={onClose} />;
  }
  if (confirm) {
    return (
      <ConfirmSheet
        title={t('social.deletePost')}
        text={t('social.deletePostText')}
        danger
        onClose={onClose}
        onConfirm={after(async () => {
          await postsApi.remove(post.id);
          markDeleted(post.id);
        })}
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
              icon="ocultar"
              title={t(post.archived ? 'social.unarchive' : 'social.archive')}
              onPress={() => run(() => discoveryApi.archive(post.id, !post.archived))}
            />
            <ListItem
              icon="papelera"
              title={t('social.deletePost')}
              last
              onPress={() => setConfirm(true)}
            />
          </>
        ) : (
          <>
            <ListItem icon="compartir" title={t('social.share')} onPress={onShare} />
            {collaborator ? (
              <ListItem
                icon="cerrar"
                title={t('social.leaveCollab')}
                onPress={() => run(() => discoveryApi.answerCollab(post.id, false))}
              />
            ) : null}
            <ListItem
              icon="escudo-alerta"
              title={t('social.report.publicacion')}
              last
              onPress={() => setReport(true)}
            />
          </>
        )}
      </View>
      <StatusText message={change.error} />
    </Sheet>
  );
}
