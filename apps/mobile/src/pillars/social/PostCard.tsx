import type { Post } from '@lumen/contracts';
import { Badge, IconButton, Text, radius, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { haptic } from '@/shell/haptics';
import { useTimeAgo } from '@/shell/useFormatDate';
import { useIsDesktop } from '@/shell/useLayout';
import { PersonAvatar } from './PersonAvatar';
import { postsApi } from './api';
import { CollectionSheet } from './CollectionSheet';
import { LumenTagLink } from './LumenTagLink';
import { MediaView } from './MediaView';
import { PostMenu } from './PostMenu';
import { nameOf } from './profileName';
import { RichText } from './RichText';
import { ShareSheet } from './ShareSheet';
import { ICON_HANG } from '@/shell/Screen';

type Sheet = 'share' | 'collection' | 'menu' | null;

const DOT = 6;

/** Alto de una foto vertical respecto a su ancho (4:5). */
const PORTRAIT_RATIO = 5 / 4;

/** Fotos del carrusel, deslizables (SOC-04). */
function Carousel({ post }: { post: Post }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const desktop = useIsDesktop();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const total = post.media.length;
  // Las fotos verticales se enseñan en 4:5 para no cortarlas en cuadrado; el resto, cuadradas.
  const first = post.media[0];
  const ratio = first && first.height > first.width ? PORTRAIT_RATIO : 1;
  return (
    // En el móvil la foto va de borde a borde de la pantalla, sin el margen del texto.
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={
        desktop ? { borderRadius: radius.lg, overflow: 'hidden' } : { marginHorizontal: -space[5] }
      }
    >
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) =>
          width && setIndex(Math.round(e.nativeEvent.contentOffset.x / width))
        }
      >
        {post.media.map((media, i) => (
          <MediaView
            key={media.id}
            media={media}
            active={i === index}
            label={t('social.photoOf', { index: i + 1, total })}
            style={{ width, height: width * ratio }}
          />
        ))}
      </ScrollView>
      {total > 1 ? (
        <View
          accessible
          accessibilityLabel={t('social.photoOf', { index: index + 1, total })}
          style={{
            flexDirection: 'row',
            justifyContent: 'center',
            gap: space[1],
            paddingTop: space[2],
          }}
        >
          {post.media.map((media, i) => (
            <View
              key={media.id}
              style={{
                width: DOT,
                height: DOT,
                borderRadius: DOT / 2,
                backgroundColor: i === index ? colors.ink : colors.border,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Estado de una publicación en pantalla: me gusta, guardado y las hojas de compartir y más. */
export function usePostCard(initial: Post, onRemoved?: () => void) {
  const [post, setPost] = useState(initial);
  useEffect(() => setPost(initial), [initial]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const open = () => router.push({ pathname: '/social/publicacion/[id]', params: { id: post.id } });
  /** El corazón cambia al instante; si el servidor no lo acepta, vuelve a como estaba. */
  const like = async () => {
    const { liked, likes } = post;
    if (!liked) haptic.tap();
    setPost((p) => ({
      ...p,
      liked: !liked,
      likes: likes === null ? null : Math.max(0, likes + (liked ? -1 : 1)),
    }));
    try {
      const result = await postsApi.like(post.id, !liked);
      setPost((p) => ({ ...p, ...result }));
    } catch (error) {
      setPost((p) => ({ ...p, liked, likes }));
      throw error;
    }
  };
  const toggleSave = async () => {
    if (!post.saved) return setSheet('collection');
    await postsApi.unsave(post.id);
    setPost((p) => ({ ...p, saved: false }));
  };
  const close = () => setSheet(null);
  const sheets = (
    <>
      {sheet === 'share' ? (
        <ShareSheet
          post={post}
          onClose={close}
          onSaveTo={() => setSheet('collection')}
          onReposted={(reposted) => setPost((p) => ({ ...p, reposted }))}
        />
      ) : null}
      {sheet === 'collection' ? (
        <CollectionSheet
          postId={post.id}
          onClose={close}
          onSaved={() => setPost((p) => ({ ...p, saved: true }))}
        />
      ) : null}
      {sheet === 'menu' ? (
        <PostMenu
          post={post}
          onClose={close}
          onShare={() => setSheet('share')}
          onRemoved={onRemoved}
        />
      ) : null}
    </>
  );
  return { post, open, like, toggleSave, setSheet, sheets };
}

export type PostCardState = ReturnType<typeof usePostCard>;

/** Autora con su insignia, una línea de detalle y «Más». */
export function PostAuthor({
  card,
  meta,
  location,
}: {
  card: PostCardState;
  meta: string;
  /** Lugar de la publicación: lleva a lo publicado allí (SOC-12). */
  location?: string | null;
}) {
  const { t } = useTranslation();
  const { post } = card;
  const name = nameOf(post.author);
  const toProfile = () =>
    router.push({
      pathname: '/social/perfil/[usuario]',
      params: { usuario: post.author.username },
    });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      {/* La foto también lleva al perfil; para el lector de pantalla basta el enlace del nombre. */}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={name}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={toProfile}
      >
        <PersonAvatar person={post.author} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={name} onPress={toProfile}>
          <Text variant="label">{name}</Text>
        </Pressable>
        <View style={{ flexDirection: 'row' }}>
          {location ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('social.postsAt', { place: location })}
              onPress={() =>
                router.push({ pathname: '/social/lugar', params: { nombre: location } })
              }
              style={{ flexShrink: 1 }}
            >
              <Text variant="bodySm" tone="inkMuted" numberOfLines={1}>
                {location}
              </Text>
            </Pressable>
          ) : null}
          <Text variant="bodySm" tone="inkMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {location && meta ? ` · ${meta}` : meta}
          </Text>
        </View>
      </View>
      {/* El dibujo de los tres puntos, y no su zona de toque, llega al margen. */}
      <View style={{ marginRight: -ICON_HANG }}>
        <IconButton icon="mas" label={t('social.more')} onPress={() => card.setSheet('menu')} />
      </View>
    </View>
  );
}

/** Me gusta, comentar, compartir y guardar (SOC-17). */
export function PostActions({ card }: { card: PostCardState }) {
  const { t } = useTranslation();
  const { post } = card;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <IconButton
        icon="me-gusta"
        label={t('social.like')}
        active={post.liked}
        onPress={() => void card.like().catch(() => undefined)}
      />
      <IconButton icon="chat" label={t('social.comment')} onPress={card.open} />
      <IconButton
        icon="compartir"
        label={t('social.share')}
        onPress={() => card.setSheet('share')}
      />
      <View style={{ flex: 1 }} />
      <IconButton
        icon="guardar"
        label={t('social.savePost')}
        active={post.saved}
        onPress={() => void card.toggleSave().catch(() => undefined)}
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
}: {
  post: Post;
  onRemoved?: () => void;
  /** En el detalle los comentarios ya están debajo: no se repite el enlace. */
  inDetail?: boolean;
}) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const card = usePostCard(initial, onRemoved);
  const { post } = card;
  const collaborators = post.collaborators.map((c) => `@${c.username}`).join(', ');
  const meta = [
    collaborators && t('social.withCollaborators', { names: collaborators }),
    timeAgo(post.createdAt),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={{ gap: space[2] }}>
      <PostAuthor card={card} meta={meta} location={post.location} />
      <Carousel post={post} />
      <PostActions card={card} />
      {post.aiGenerated ? <Badge label={t('social.aiBadge')} /> : null}
      {post.lumenTag ? <LumenTagLink tag={post.lumenTag} /> : null}
      {/* Sin «me gusta» todavía no se cuenta nada: un cero en negrita solo resalta el vacío. */}
      {post.likes ? <Text variant="label">{t('social.likes', { count: post.likes })}</Text> : null}
      {post.caption ? (
        <RichText
          text={post.caption}
          prefix={<Text variant="label">{`${post.author.username} `}</Text>}
        />
      ) : null}
      {post.comments && !inDetail ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('social.comments', { count: post.comments })}
          onPress={card.open}
        >
          <Text variant="bodySm" tone="inkMuted">
            {t('social.comments', { count: post.comments })}
          </Text>
        </Pressable>
      ) : null}
      {card.sheets}
    </View>
  );
}
