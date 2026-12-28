import { COMMENT_MAX, type Comment } from '@lumen/contracts';
import { IconButton, Text, fontFamily, space, useTheme } from '@lumen/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, type TextInput } from 'react-native';
import { useAction } from '@/api/useAction';
import { unlessGone } from '@/api/unlessGone';
import { usePaged } from '@/api/usePaged';
import { LoadMore } from '@/shell/LoadMore';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useNotedAction } from '@/shell/FailureNote';
import { LoadError } from '@/shell/LoadError';
import { useTimeAgo } from '@/shell/useFormatDate';
import { useSession } from '@/state/session';
import { postsApi } from './api';
import { openProfile } from './navigation';
import { PersonAvatar } from './PersonAvatar';
import { PillComposer, rest } from './PillComposer';
import { nameOf } from './profileName';
import { ReportSheet } from './ReportSheet';
import { RichText } from './RichText';

/** Hasta aquí se cargan páginas para llegar al último comentario al abrir desde un aviso. */
const JUMP_MAX = 500;
const STRONG = { fontFamily: fontFamily('sans', '600') };

/** Cargar otra página no repinta los que ya estaban: `onDeleted` solo depende de su comentario. */
const CommentRow = memo(
  CommentRowView,
  (before, after) => before.comment === after.comment && before.onReply === after.onReply,
);

function CommentRowView({
  comment,
  onDeleted,
  onReply,
}: {
  comment: Comment;
  onDeleted: () => void;
  onReply: (username: string) => void;
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const me = useSession((s) => s.account?.id ?? '');
  const timeAgo = useTimeAgo();
  const [{ liked, likes }, setLike] = useState({ liked: comment.liked, likes: comment.likes });
  const [sheet, setSheet] = useState<'report' | 'delete' | null>(null);
  const toggle = useNotedAction(async () => {
    const before = { liked, likes };
    setLike({ liked: !liked, likes: Math.max(0, likes + (liked ? -1 : 1)) });
    try {
      await postsApi.likeComment(comment.id, !liked);
    } catch (error) {
      setLike(before);
      throw error;
    }
  });
  const name = nameOf(comment.author);
  const close = () => setSheet(null);
  return (
    <View style={{ flexDirection: 'row', gap: space[3], paddingVertical: space[2] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('social.openProfile', { name })}
        onPress={() => openProfile(comment.author.username)}
      >
        <PersonAvatar person={comment.author} />
      </Pressable>
      <View style={{ flex: 1, gap: space[1] }}>
        <Text variant="label">
          {comment.hidden
            ? `${comment.author.username} · ${t('social.hiddenComment')}`
            : comment.author.username}
          <Text variant="caption" tone="inkMuted">
            {`  ${timeAgo(comment.createdAt)}`}
          </Text>
        </Text>
        <RichText text={comment.body} style={{ fontSize: 14, lineHeight: 20 }} />
        <View style={{ flexDirection: 'row', gap: space[4] }}>
          {likes ? (
            <Text variant="caption" tone="inkMuted" style={STRONG}>
              {t('social.commentLikes', { count: likes })}
            </Text>
          ) : null}
          {comment.author.accountId === me ? null : (
            <>
              <RowAction
                label={t('social.replyTo', { name })}
                text={t('social.reply')}
                onPress={() => onReply(comment.author.username)}
              />
              <RowAction
                label={`${t('social.report.comentario')}, ${name}`}
                text={t('social.reportShort')}
                onPress={() => setSheet('report')}
              />
            </>
          )}
          {comment.canDelete ? (
            <RowAction
              label={`${t('social.deleteComment')}, ${name}`}
              text={t('social.deleteComment')}
              onPress={() => setSheet('delete')}
            />
          ) : null}
        </View>
      </View>
      <IconButton
        icon="me-gusta"
        label={t('social.likeComment', { name })}
        active={liked}
        size={15}
        color={liked ? skin?.accent : undefined}
        onPress={() => void toggle.run()}
      />
      {sheet === 'report' ? (
        <ReportSheet target={{ kind: 'comentario', targetId: comment.id }} onClose={close} />
      ) : null}
      {sheet === 'delete' ? (
        <ConfirmSheet
          title={t('social.deleteComment')}
          text={t('social.deleteCommentText')}
          danger
          onConfirm={async () => {
            await unlessGone(postsApi.deleteComment(comment.id));
            onDeleted();
          }}
          onClose={close}
        />
      ) : null}
    </View>
  );
}

/** Acción pequeña bajo un comentario (responder, denunciar, eliminar). */
function RowAction({
  label,
  text,
  onPress,
}: {
  /** Lo que oye el lector de pantalla: qué hace y de quién es el comentario. */
  label: string;
  text: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={12}>
      <Text variant="caption" tone="inkMuted" style={STRONG}>
        {text}
      </Text>
    </Pressable>
  );
}

/**
 * Comentarios de una publicación, paginados (m-soc-publicacion, SOC-17). Lo que se envía o se borra
 * cambia la lista en el sitio: volver a pedirla la dejaría en la primera página. Con `toEnd` se
 * cargan páginas hasta el último, que es al que lleva el aviso.
 */
export function useComments(
  postId: string,
  { toEnd, onChange }: { toEnd: boolean; onChange: () => void },
) {
  const fetchComments = useCallback(
    async (cursor: string | null) => {
      const page = await postsApi.comments(postId, cursor);
      return { items: page.comments, next: page.next };
    },
    [postId],
  );
  const paged = usePaged(fetchComments);
  const { items, setItems, next, busy, moreFailed, more } = paged;
  // Van al final aunque queden páginas por cargar; cuando llega la suya, no se repiten.
  const [sent, setSent] = useState<Comment[]>([]);
  const shown = useMemo(
    () => [...items, ...sent.filter((s) => !items.some((c) => c.id === s.id))],
    [items, sent],
  );
  const jumping = useRef(toEnd);
  useEffect(() => {
    if (!jumping.current || busy || moreFailed) return;
    if (next && items.length < JUMP_MAX) more();
    else if (items.length) jumping.current = false;
  }, [busy, moreFailed, next, items.length, more]);
  return {
    ...paged,
    items: shown,
    added: (comment: Comment) => {
      setSent((current) => [...current, comment]);
      onChange();
    },
    removed: (id: string) => {
      const others = (current: Comment[]) => current.filter((c) => c.id !== id);
      setItems(others);
      setSent(others);
      onChange();
    },
  };
}

export function CommentList({
  count,
  comments,
  onReply,
}: {
  count: number;
  /** Tiene que ser estable: cada fila solo se repinta si cambia lo suyo. */
  onReply: (username: string) => void;
  comments: ReturnType<typeof useComments>;
}) {
  const { t } = useTranslation();
  return (
    <>
      <View>
        <Text variant="titleSm" accessibilityRole="header">
          {t('social.comments', { count })}
        </Text>
        {comments.failed ? <LoadError onRetry={comments.reload} /> : null}
        {comments.items.map((c) => (
          <CommentRow
            key={c.id}
            comment={c}
            onDeleted={() => comments.removed(c.id)}
            onReply={onReply}
          />
        ))}
      </View>
      <LoadMore {...comments} />
    </>
  );
}

/** Caja para escribir un comentario, fija al pie. */
export function CommentBox({
  postId,
  replyTo,
  onSent,
}: {
  postId: string;
  /** A quién se responde: su @usuario va delante. Un objeto nuevo en cada toque en «Responder». */
  replyTo: { username: string } | null;
  onSent: (comment: Comment) => void;
}) {
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!replyTo) return;
    const mention = `@${replyTo.username} `;
    // Al cambiar de persona se cambia la mención de delante; lo escrito se queda.
    setBody((now) => `${mention}${now.replace(/^@\S+ /, '')}`.slice(0, COMMENT_MAX));
    input.current?.focus();
  }, [replyTo]);
  const send = useAction(async () => {
    const written = body.trim();
    const comment = await postsApi.comment(postId, written);
    setBody((now) => rest(now, written));
    onSent(comment);
  });
  return (
    <PillComposer
      inputRef={input}
      label={t('social.addComment')}
      value={body}
      onChangeText={setBody}
      maxLength={COMMENT_MAX}
      action={t('social.publish')}
      onSubmit={body.trim() && !send.busy ? () => void send.run() : undefined}
      note={send.error ? t('social.commentFailed') : undefined}
      failed
    />
  );
}
