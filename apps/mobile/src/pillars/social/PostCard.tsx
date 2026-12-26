import type { Post } from '@lumen/contracts';
import { Badge, IconButton, StatusText, Text, space, useTheme } from '@lumen/ui';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useTimeAgo } from '@/shell/useFormatDate';
import { LumenTagLink } from './LumenTagLink';
import { PostAuthor, REGULAR } from './PostAuthor';
import { Dots, PostCarousel } from './PostCarousel';
import { RichText } from './RichText';
import { usePostCard, type PostCardState } from './usePostCard';

/** Me gusta, comentar, compartir y guardar (SOC-17). */
function PostActions({ card, photo = 0 }: { card: PostCardState; photo?: number }) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const { post } = card;
  const photos = post.media.length;
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center' },
        // Órbita: los iconos quedan a 4 px del borde.
        skin ? { marginHorizontal: space[1] - space[4], paddingTop: space[1] } : null,
      ]}
    >
      <IconButton
        icon="me-gusta"
        size={skin ? 26 : undefined}
        color={skin && post.liked ? skin.accent : undefined}
        label={t('social.like')}
        active={post.liked}
        onPress={() => void card.like()}
      />
      <IconButton
        icon="chat"
        size={skin ? 25 : undefined}
        label={t('social.comment')}
        onPress={card.open}
      />
      <IconButton
        icon="compartir"
        label={t('social.share')}
        onPress={() => card.setSheet('share')}
      />
      {skin && photos > 1 ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 22,
            flexDirection: 'row',
            justifyContent: 'center',
            gap: space[1],
          }}
        >
          <Dots count={photos} index={photo} />
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      <IconButton
        icon="guardar"
        label={t('social.savePost')}
        active={post.saved}
        onPress={() => void card.toggleSave()}
      />
    </View>
  );
}

/**
 * Publicación del feed y del detalle (m-soc-feed, m-soc-publicacion, SOC-17). En el feed solo se
 * vuelve a pintar si cambia su publicación: cargar otra página no repinta las que ya estaban.
 */
export const PostCard = memo(PostCardView, (before, after) => {
  // `onRemoved` se crea en cada pintado de la lista, pero solo depende del id de la publicación.
  return before.post === after.post && before.inDetail === after.inDetail;
});

function PostCardView({
  post: initial,
  onRemoved,
  inDetail,
  lazy,
}: {
  post: Post;
  /** Más abajo en una lista: sus fotos esperan a que se acerque. */
  lazy?: boolean;
  onRemoved?: () => void;
  /** En el detalle los comentarios ya están debajo: no se repite el enlace. */
  inDetail?: boolean;
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const timeAgo = useTimeAgo();
  const card = usePostCard(initial, onRemoved);
  const [photo, setPhoto] = useState(0);
  const { post } = card;
  const collaborators = post.collaborators.map((c) => `@${c.username}`).join(', ');
  const posted = timeAgo(post.createdAt);
  const comments = t(skin ? 'social.viewComments' : 'social.comments', { count: post.comments });
  // En Órbita la hora va al pie, bajo el texto; en el resto de LUMEN, junto al nombre.
  const meta = [
    collaborators && t('social.withCollaborators', { names: collaborators }),
    skin ? null : posted,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={skin ? { gap: space[1], paddingBottom: space[4] } : { gap: space[2] }}>
      <PostAuthor card={card} meta={meta} location={post.location} />
      <PostCarousel post={post} lazy={lazy} index={photo} onIndex={setPhoto} />
      <PostActions card={card} photo={photo} />
      <StatusText variant="bodySm" message={card.failed ? t('errors.generic') : null} />
      {post.aiGenerated ? <Badge label={t('social.aiBadge')} /> : null}
      {post.lumenTag ? <LumenTagLink tag={post.lumenTag} /> : null}
      {/* Sin «me gusta» todavía no se cuenta nada: un cero en negrita solo resalta el vacío. */}
      {post.likes ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('social.likes', { count: post.likes })}
          accessibilityHint={t('social.likers')}
          onPress={() => card.setSheet('likers')}
          hitSlop={space[2]}
          style={{ alignSelf: 'flex-start' }}
        >
          <Text variant="label">{t('social.likes', { count: post.likes })}</Text>
        </Pressable>
      ) : null}
      {post.caption ? (
        <RichText
          text={post.caption}
          prefix={<Text variant="label">{`${post.author.username} `}</Text>}
        />
      ) : null}
      {post.comments && !inDetail ? (
        <Pressable accessibilityRole="link" accessibilityLabel={comments} onPress={card.open}>
          <Text variant="bodySm" tone="inkMuted">
            {comments}
          </Text>
        </Pressable>
      ) : null}
      {skin ? (
        <Text variant="caption" tone="inkMuted" style={REGULAR}>
          {posted}
        </Text>
      ) : null}
      {card.sheets}
    </View>
  );
}
