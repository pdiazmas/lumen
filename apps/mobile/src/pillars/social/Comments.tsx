import { COMMENT_MAX, type Comment } from '@lumen/contracts';
import { Avatar, Button, IconButton, ListItem, Text, TextField, space } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { usePaged } from '@/api/usePaged';
import { postsApi } from './api';
import { nameOf } from './ProfileHeader';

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
  const [liked, setLiked] = useState(comment.liked);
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
      leading={<Avatar name={nameOf(comment.author)} verified={comment.author.verified} />}
      title={nameOf(comment.author)}
      subtitle={comment.body}
      last={last}
      trailing={
        <View style={{ flexDirection: 'row' }}>
          {comment.canDelete ? (
            <IconButton
              icon="papelera"
              label={t('social.deleteComment')}
              onPress={() => void remove().catch(() => undefined)}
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
