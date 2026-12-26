import { COMMENT_MAX, type Comment } from '@lumen/contracts';
import {
  Button,
  IconButton,
  ListItem,
  Text,
  TextField,
  fontFamily,
  space,
  useTheme,
} from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { usePaged } from '@/api/usePaged';
import { useSession } from '@/state/session';
import { PersonAvatar } from './PersonAvatar';
import { postsApi } from './api';
import { nameOf } from './profileName';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ReportSheet } from './ReportSheet';
import { PillComposer } from './PillComposer';
import { useTimeAgo } from '@/shell/useFormatDate';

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
  const timeAgo = useTimeAgo();
  const toggle = async () => {
    await postsApi.likeComment(comment.id, !liked);
    setLiked(!liked);
  };
  const remove = async () => {
    await postsApi.deleteComment(comment.id);
    onDeleted();
  };
  const { skin } = useTheme();
  const mine = comment.author.accountId === me;
  const sheets = (
    <>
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
          danger
          onConfirm={remove}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </>
  );
  const like = (
    <IconButton
      icon="me-gusta"
      label={t('social.like')}
      active={liked}
      size={skin ? 15 : undefined}
      color={skin && liked ? skin.accent : undefined}
      onPress={() => void toggle().catch(() => undefined)}
    />
  );
  const title = comment.hidden
    ? `${nameOf(comment.author)} · ${t('social.hiddenComment')}`
    : nameOf(comment.author);
  if (skin) {
    return (
      <View style={{ flexDirection: 'row', gap: space[3], paddingVertical: space[2] }}>
        <PersonAvatar person={comment.author} />
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="label">
            {comment.hidden
              ? `${comment.author.username} · ${t('social.hiddenComment')}`
              : comment.author.username}
            <Text variant="caption" tone="inkMuted">
              {`  ${timeAgo(comment.createdAt)}`}
            </Text>
          </Text>
          <Text variant="bodySm">{comment.body}</Text>
          <View style={{ flexDirection: 'row', gap: space[4] }}>
            {comment.likes ? (
              <Text
                variant="caption"
                tone="inkMuted"
                style={{ fontFamily: fontFamily('sans', '600') }}
              >
                {t('social.commentLikes', { count: comment.likes })}
              </Text>
            ) : null}
            {mine ? null : (
              <RowAction
                label={t('social.report.comentario')}
                text={t('social.reportShort')}
                onPress={() => setReport(true)}
              />
            )}
            {comment.canDelete ? (
              <RowAction label={t('social.deleteComment')} onPress={() => setDeleting(true)} />
            ) : null}
          </View>
        </View>
        {like}
        {sheets}
      </View>
    );
  }
  return (
    <ListItem
      leading={<PersonAvatar person={comment.author} />}
      title={title}
      subtitle={comment.body}
      last={last}
      trailing={
        <View style={{ flexDirection: 'row' }}>
          {mine ? null : (
            <IconButton
              icon="escudo-alerta"
              label={t('social.report.comentario')}
              onPress={() => setReport(true)}
            />
          )}
          {sheets}
          {comment.canDelete ? (
            <IconButton
              icon="papelera"
              label={t('social.deleteComment')}
              onPress={() => setDeleting(true)}
            />
          ) : null}
          {like}
        </View>
      }
    />
  );
}

/** Acción pequeña bajo un comentario (denunciar, eliminar). */
function RowAction({
  label,
  text,
  onPress,
}: {
  label: string;
  /** Texto visible si es más corto que el nombre que oye el lector de pantalla. */
  text?: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8}>
      <Text variant="caption" tone="inkMuted" style={{ fontFamily: fontFamily('sans', '600') }}>
        {text ?? label}
      </Text>
    </Pressable>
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
  const { skin } = useTheme();
  const submit = body.trim() && !send.busy ? () => void send.run() : undefined;
  if (skin) {
    return (
      <PillComposer
        label={t('social.addComment')}
        value={body}
        onChangeText={setBody}
        maxLength={COMMENT_MAX}
        action={t('social.publish')}
        onSubmit={submit}
        note={send.error ? t('social.commentFailed') : undefined}
        failed
      />
    );
  }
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
      <IconButton icon="enviar" label={t('social.send')} onPress={submit} />
    </View>
  );
}
