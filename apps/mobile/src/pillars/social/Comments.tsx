import { COMMENT_MAX, type Comment } from '@lumen/contracts';
import { Button, IconButton, ListItem, Text, TextField, space } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { usePaged } from '@/api/usePaged';
import { useSession } from '@/state/session';
import { PersonAvatar } from './PersonAvatar';
import { postsApi } from './api';
import { nameOf } from './profileName';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ReportSheet } from './ReportSheet';

function CommentRow({
  comment,
  last,
  onDeleted,
}: {
  comment: Comment;
  last: boolean;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const me = useSession((s) => s.account?.id ?? '');
  const [liked, setLiked] = useState(comment.liked);
  const [report, setReport] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const toggle = async () => {
    await postsApi.likeComment(comment.id, !liked);
    setLiked(!liked);
  };
  const remove = async () => {
    await postsApi.deleteComment(comment.id);
    onDeleted();
  };
  return (
    <ListItem
      leading={<PersonAvatar person={comment.author} />}
      title={
        comment.hidden
          ? `${nameOf(comment.author)} · ${t('social.hiddenComment')}`
          : nameOf(comment.author)
      }
      subtitle={comment.body}
      last={last}
      trailing={
        <View style={{ flexDirection: 'row' }}>
          {comment.author.accountId === me ? null : (
            <IconButton
              icon="escudo-alerta"
              label={t('social.report.comentario')}
              onPress={() => setReport(true)}
            />
          )}
          {report ? (
            <ReportSheet
              target={{ kind: 'comentario', targetId: comment.id }}
              onClose={() => setReport(false)}
            />
          ) : null}
          {deleting ? (
            <ConfirmSheet
              title={t('social.deleteComment')}
              text={t('social.deleteCommentText')}
              onConfirm={remove}
              onClose={() => setDeleting(false)}
            />
          ) : null}
          {comment.canDelete ? (
            <IconButton
              icon="papelera"
              label={t('social.deleteComment')}
              onPress={() => setDeleting(true)}
            />
          ) : null}
          <IconButton
            icon="me-gusta"
            label={t('social.like')}
            active={liked}
            onPress={() => void toggle().catch(() => undefined)}
          />
        </View>
      }
    />
  );
}

/** Comentarios de una publicación, paginados (m-soc-publicacion, SOC-17). */
export function useComments(postId: string, onChange: () => void) {
  const fetchComments = useCallback(
    async (cursor: string | null) => {
      const page = await postsApi.comments(postId, cursor);
      return { items: page.comments, next: page.next };
    },
    [postId],
  );
  const paged = usePaged(fetchComments);
  const { reload } = paged;
  const changed = useCallback(() => {
    reload();
    onChange();
  }, [reload, onChange]);
  return { ...paged, changed };
}

export function CommentList({
  count,
  comments,
}: {
  count: number;
  comments: ReturnType<typeof useComments>;
}) {
  const { t } = useTranslation();
  return (
    <>
      <View>
        <Text variant="titleSm">{t('social.comments', { count })}</Text>
        {comments.items.map((c, i) => (
          <CommentRow
            key={c.id}
            comment={c}
            last={i === comments.items.length - 1}
            onDeleted={comments.changed}
          />
        ))}
      </View>
      {comments.next ? (
        <Button label={t('social.loadMore')} variant="ghost" onPress={comments.more} />
      ) : null}
    </>
  );
}

/** Caja para escribir un comentario, fija al pie. */
export function CommentBox({ postId, onSent }: { postId: string; onSent: () => void }) {
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const send = useAction(async () => {
    await postsApi.comment(postId, body.trim());
    setBody('');
    onSent();
  });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
      <View style={{ flex: 1 }}>
        <TextField
          label={t('social.addComment')}
          value={body}
          onChangeText={setBody}
          maxLength={COMMENT_MAX}
          error={send.error ? t('social.commentFailed') : undefined}
        />
      </View>
      <IconButton
        icon="enviar"
        label={t('social.send')}
        onPress={body.trim() && !send.busy ? () => void send.run() : undefined}
      />
    </View>
  );
}
