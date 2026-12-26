import { extractTags, type Post } from '@lumen/contracts';
import { ListItem, Sheet, StatusText, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSession } from '@/state/session';
import { markDeleted } from './deletedPosts';
import { discoveryApi, postsApi } from './api';
import { useAction } from '@/api/useAction';
import { unlessGone } from '@/api/unlessGone';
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
  onSaveTo,
  onRemoved,
}: {
  post: Post;
  onClose: () => void;
  onShare: () => void;
  onSaveTo: () => void;
  onRemoved?: () => void;
}) {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const me = account?.id ?? '';
  const tagged =
    !!account?.username && extractTags(post.caption).mentions.includes(account.username);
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
          await unlessGone(postsApi.remove(post.id));
          markDeleted(post.id);
        })}
      />
    );
  }
  const remove = (
    <ListItem
      icon="papelera"
      title={t('social.deletePost')}
      last
      onPress={() => setConfirm(true)}
    />
  );
  // Lo ya guardado se pasa a otra colección desde aquí: el marcador lo quita de guardados.
  const move = post.saved ? (
    <ListItem icon="guardar" title={t('social.moveToCollection')} onPress={onSaveTo} />
  ) : null;
  return (
    <Sheet visible title={t('social.more')} onClose={onClose}>
      <View>
        {post.removed ? (
          <>
            <Text tone="inkMuted">{t('social.removedText')}</Text>
            <ListItem
              icon="escudo-alerta"
              title={t('social.removedWhy')}
              onPress={() => {
                onClose();
                router.push('/seguridad/denuncias');
              }}
            />
            {remove}
          </>
        ) : post.own ? (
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
            {move}
            {remove}
          </>
        ) : (
          <>
            <ListItem icon="compartir" title={t('social.share')} onPress={onShare} />
            {move}
            {collaborator ? (
              <ListItem
                icon="cerrar"
                title={t('social.leaveCollab')}
                onPress={() => run(() => discoveryApi.answerCollab(post.id, false))}
              />
            ) : null}
            {tagged ? (
              <ListItem
                icon="cerrar"
                title={t('social.untag')}
                onPress={() => run(() => discoveryApi.untag(post.id))}
              />
            ) : null}
            {collaborator ? null : (
              <ListItem
                icon="ocultar"
                title={t('social.notInterested')}
                subtitle={t('social.notInterestedText')}
                onPress={() => run(() => postsApi.notInterested(post.id))}
              />
            )}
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
