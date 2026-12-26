import type { Post } from '@lumen/contracts';
import {
  Avatar,
  Badge,
  IconButton,
  Text,
  VerifiedBadge,
  onMedia,
  radius,
  space,
  useTheme,
  fontFamily,
  StatusText,
} from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { haptic } from '@/shell/haptics';
import { useTimeAgo } from '@/shell/useFormatDate';
import { useIsDesktop } from '@/shell/useLayout';
import { useOnScreen } from '@/shell/useOnScreen';
import { PersonAvatar } from './PersonAvatar';
import { postsApi } from './api';
import { CollectionSheet } from './CollectionSheet';
import { LumenTagLink } from './LumenTagLink';
import { MediaView } from './MediaView';
import { PostMenu } from './PostMenu';
import { nameOf } from './profileName';
import { RichText } from './RichText';
import { ShareSheet } from './ShareSheet';
import { useVideoSound } from './sound';
import { ICON_HANG, useScreenMargin } from '@/shell/Screen';
import { MediaImage } from './MediaImage';

type Sheet = 'share' | 'collection' | 'menu' | null;

const DOT = 6;

/** Alto de una foto vertical respecto a su ancho (4:5). */
const PORTRAIT_RATIO = 5 / 4;

/** Fotos del carrusel, deslizables (SOC-04). */
function Carousel({
  post,
  lazy,
  index,
  onIndex,
}: {
  post: Post;
  lazy?: boolean;
  index: number;
  onIndex: (index: number) => void;
}) {
  const { t } = useTranslation();
  const { colors, skin } = useTheme();
  const desktop = useIsDesktop();
  const margin = useScreenMargin();
  const [width, setWidth] = useState(0);
  const total = post.media.length;
  // Solo se reproduce el vídeo que está a la vista, no todos los de la lista.
  const frame = useRef<ComponentRef<typeof View>>(null);
  const current = post.media[index];
  const video = current?.kind === 'video';
  // Lo que queda lejos no se descarga hasta acercarse; ya cargado, no se quita.
  const [loaded, setLoaded] = useState(!lazy);
  const place = useOnScreen(frame, video || !loaded);
  useEffect(() => {
    if (place !== 'far') setLoaded(true);
  }, [place]);
  const sound = useVideoSound('feed');
  const [paused, setPaused] = useState(false);
  // Las fotos verticales se enseñan en 4:5 para no cortarlas en cuadrado; el resto, cuadradas.
  const first = post.media[0];
  const ratio = first && first.height > first.width ? PORTRAIT_RATIO : 1;
  return (
    // En el móvil la foto va de borde a borde de la pantalla, sin el margen del texto.
    <View
      ref={frame}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      // El hueco de la foto se reserva antes de medir el ancho: la tarjeta no da un salto al cargar.
      style={[
        { aspectRatio: 1 / ratio },
        desktop ? { borderRadius: radius.lg, overflow: 'hidden' } : { marginHorizontal: -margin },
      ]}
    >
      <ScrollView
        horizontal
        pagingEnabled
        // Con una sola foto no hay nada que pasar: el gesto de lado cambia de sección.
        scrollEnabled={total > 1}
        bounces={false}
        showsHorizontalScrollIndicator={false}
        // Mientras se desliza, no al parar: la siguiente ya está cuando llega.
        scrollEventThrottle={50}
        onScroll={(e) => width && onIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {post.media.map((media, i) => {
          const style = { width, height: width * ratio };
          // De un carrusel, la que se ve y sus vecinas.
          if (!loaded || Math.abs(i - index) > 1) {
            return <View key={media.id} style={[style, { backgroundColor: colors.surface1 }]} />;
          }
          return (
            <MediaView
              key={media.id}
              media={media}
              active={place === 'visible' && i === index && !paused}
              waiting={place === 'far' || i !== index}
              muted={!sound.on}
              label={mediaLabel(t, post, i)}
              style={style}
            />
          );
        })}
      </ScrollView>
      {video ? (
        <View
          style={{
            position: 'absolute',
            right: space[2],
            bottom: space[2],
            flexDirection: 'row',
          }}
        >
          <PauseButton paused={paused} onChange={setPaused} />
          <SoundButton sound={sound} />
        </View>
      ) : null}
      {total > 1 && skin ? (
        // Órbita: contador «1/3» sobre la foto; los puntos van en la fila de acciones.
        <View
          accessible
          accessibilityLabel={t('social.photoOf', { index: index + 1, total })}
          style={{
            position: 'absolute',
            top: space[3],
            right: space[3],
            paddingVertical: 3,
            paddingHorizontal: 9,
            borderRadius: radius.lg,
            backgroundColor: colors.scrim,
          }}
        >
          <Text variant="caption" style={[onMedia, { fontFamily: fontFamily('sans', '600') }]}>
            {`${index + 1}/${total}`}
          </Text>
        </View>
      ) : null}
      {total > 1 && !skin ? (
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
          <Dots count={total} index={index} />
        </View>
      ) : null}
    </View>
  );
}

/** Qué se ve en cada foto o vídeo de una publicación, para el lector de pantalla. */
export const mediaLabel = (t: TFunction, post: Post, index: number) => {
  const name = nameOf(post.author);
  if (post.media[index]?.kind === 'video') return t('social.reelOf', { name });
  return post.media.length > 1
    ? t('social.photoOfBy', { index: index + 1, total: post.media.length, name })
    : t('social.photoBy', { name });
};

/** Parar un vídeo o seguirlo: el gesto de tocarlo no lo encuentra un lector de pantalla. */
export function PauseButton({
  paused,
  onChange,
}: {
  paused: boolean;
  onChange: (paused: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon={paused ? 'reproducir' : 'pausa'}
      size={20}
      color={onMedia.color}
      label={t(paused ? 'social.play' : 'social.pauseStory')}
      onPress={() => onChange(!paused)}
    />
  );
}

/** Silenciar o activar el sonido de los vídeos. */
export function SoundButton({ sound }: { sound: ReturnType<typeof useVideoSound> }) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon={sound.on ? 'volume' : 'silencio'}
      size={20}
      color={onMedia.color}
      label={t(sound.on ? 'social.mute' : 'social.unmute')}
      onPress={sound.toggle}
    />
  );
}

/** Con muchas fotos, los puntos alrededor de la que se ve: todos pisaban los botones. */
const DOTS_MAX = 5;

/** Puntos del carrusel: el de la foto que se ve, resaltado. */
export function Dots({ count, index }: { count: number; index: number }) {
  const { colors, skin } = useTheme();
  const on = skin?.primary ?? colors.ink;
  const off = skin ? colors.borderStrong : colors.border;
  const shown = Math.min(count, DOTS_MAX);
  const first = Math.min(Math.max(0, index - Math.floor(DOTS_MAX / 2)), count - shown);
  return Array.from({ length: shown }, (_, i) => (
    <View
      key={i}
      style={{
        width: DOT,
        height: DOT,
        borderRadius: DOT / 2,
        backgroundColor: first + i === index ? on : off,
      }}
    />
  ));
}

/** Estado de una publicación en pantalla: me gusta, guardado y las hojas de compartir y más. */
export function usePostCard(initial: Post, onRemoved?: () => void) {
  const [post, setPost] = useState(initial);
  useEffect(() => setPost(initial), [initial]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const open = () => router.push({ pathname: '/social/publicacion/[id]', params: { id: post.id } });
  const [failed, setFailed] = useState(false);
  // Con toques seguidos hay varias peticiones a la vez: manda la última, no la que llega después.
  const latest = useRef({ like: 0, save: 0 });
  /** Lo último que dijo el servidor: ahí se vuelve si falla, no a lo que puso otro toque sin red. */
  const confirmed = useRef({ liked: initial.liked, likes: initial.likes });
  useEffect(() => {
    confirmed.current = { liked: initial.liked, likes: initial.likes };
  }, [initial]);
  /** El corazón cambia al instante; si el servidor no lo acepta, vuelve a como estaba. */
  const like = async () => {
    const { liked, likes } = post;
    const turn = ++latest.current.like;
    if (!liked) haptic.tap();
    setFailed(false);
    setPost((p) => ({
      ...p,
      liked: !liked,
      likes: likes === null ? null : Math.max(0, likes + (liked ? -1 : 1)),
    }));
    try {
      const result = await postsApi.like(post.id, !liked);
      confirmed.current = result;
      if (turn === latest.current.like) setPost((p) => ({ ...p, ...result }));
    } catch {
      if (turn !== latest.current.like) return;
      setPost((p) => ({ ...p, ...confirmed.current }));
      setFailed(true);
    }
  };
  /** Quitar de guardados es al momento; guardar pregunta dónde. */
  const toggleSave = async () => {
    if (!post.saved) return setSheet('collection');
    const turn = ++latest.current.save;
    setFailed(false);
    setPost((p) => ({ ...p, saved: false }));
    try {
      await postsApi.unsave(post.id);
    } catch {
      if (turn !== latest.current.save) return;
      setPost((p) => ({ ...p, saved: true }));
      setFailed(true);
    }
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
          onSaved={() => {
            latest.current.save += 1;
            setPost((p) => ({ ...p, saved: true }));
          }}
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
  return { post, open, like, toggleSave, failed, sheet, setSheet, sheets };
}

export type PostCardState = ReturnType<typeof usePostCard>;

export const AUTHOR_AVATAR = 34;
const FILL = { width: '100%', height: '100%' } as const;
const REGULAR = { fontFamily: fontFamily('sans', '400') } as const;

/** Autora con su insignia, una línea de detalle y «Más». */
export function PostAuthor({
  card,
  meta,
  location,
  media,
}: {
  card: PostCardState;
  meta: string;
  /** Lugar de la publicación: lleva a lo publicado allí (SOC-12). */
  location?: string | null;
  /** Va sobre una foto o un vídeo a pantalla completa. */
  media?: boolean;
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const over = media ? onMedia : null;
  const { post } = card;
  const name = nameOf(post.author);
  const toProfile = () =>
    router.push({
      pathname: '/social/perfil/[usuario]',
      params: { usuario: post.author.username },
    });
  if (skin) {
    const { photo } = post.author;
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingVertical: space[2],
          // El botón de «más» llega casi al borde, como en Órbita (4 px).
          marginRight: media ? 0 : space[1] - space[4],
        }}
      >
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={name}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onPress={toProfile}
        >
          <Avatar
            name={name}
            size={AUTHOR_AVATAR}
            photo={photo ? <MediaImage id={photo} poster style={FILL} /> : null}
          />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={name}
            onPress={toProfile}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[1],
              alignSelf: 'flex-start',
            }}
          >
            <Text variant="label" numberOfLines={1} style={[{ fontSize: 14, flexShrink: 1 }, over]}>
              {post.author.username}
            </Text>
            {post.author.verified ? <VerifiedBadge size={13} label={t('social.verified')} /> : null}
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
                <Text variant="caption" tone="inkMuted" numberOfLines={1} style={[REGULAR, over]}>
                  {location}
                </Text>
              </Pressable>
            ) : null}
            {meta ? (
              <Text
                variant="caption"
                tone="inkMuted"
                numberOfLines={1}
                style={[REGULAR, { flexShrink: 1 }, over]}
              >
                {location ? ` · ${meta}` : meta}
              </Text>
            ) : null}
          </View>
        </View>
        <IconButton
          icon="mas"
          size={20}
          label={t('social.more')}
          onPress={() => card.setSheet('menu')}
        />
      </View>
    );
  }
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
export function PostActions({ card, photo = 0 }: { card: PostCardState; photo?: number }) {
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
      <Carousel post={post} lazy={lazy} index={photo} onIndex={setPhoto} />
      <PostActions card={card} photo={photo} />
      <StatusText variant="bodySm" message={card.failed ? t('errors.generic') : null} />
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
