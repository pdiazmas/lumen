import type { Post } from '@lumen/contracts';
import {
  Badge,
  Icon,
  IconButton,
  StatusText,
  Text,
  fontFamily,
  onMedia,
  size,
  space,
  useTheme,
} from '@lumen/ui';
import type { IconName } from '@lumen/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_MIN_HEIGHT } from '@/shell/Screen';
import { useCompactNumber } from '@/shell/useCompactNumber';
import { useTimeAgo } from '@/shell/useFormatDate';
import { AdCard } from './AdCard';
import { Fade } from './Fade';
import { MediaImage } from './MediaImage';
import { MediaView } from './MediaView';
import { PostAuthor } from './PostAuthor';
import { Dots, mediaLabel } from './PostCarousel';
import { nameOf } from './profileName';
import type { FeedEntry } from './reelAds';
import { RichText } from './RichText';
import { useVideoSound } from './sound';
import { usePostCard, type PostCardState } from './usePostCard';
import { PauseButton, SoundButton } from './VideoButtons';

/** Texto abierto: hasta donde no tapa el vídeo entero. */
const EXPANDED_LINES = 12;
/** Parte de abajo de la publicación que se oscurece bajo el autor y el texto. */
const FOOT_FADE = 0.4;
/** Con el producto debajo, el autor y el texto quedan más arriba. */
const AD_FOOT_FADE = 0.6;

/** Dos toques seguidos en menos de este tiempo son un «me gusta». */
const DOUBLE_TAP_MS = 280;
const HEART_SIZE = 96;
const HEART_MS = 520;
/** Ancho de la columna de acciones, a la derecha. */
const RAIL_WIDTH = size.touch + space[2];

/** Acción de la columna derecha: icono y, debajo, cuántos. */
function RailButton({
  icon,
  label,
  count,
  active,
  activeColor,
  onPress,
}: {
  icon: IconName;
  label: string;
  count?: number;
  active?: boolean;
  /** Color del icono encendido (el corazón, en el acento de Órbita). */
  activeColor?: string;
  onPress: () => void;
}) {
  const short = useCompactNumber();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      accessibilityValue={count ? { text: String(count) } : undefined}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: size.touch,
        minHeight: size.touch,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Icon name={icon} solid={active} size={29} color={active ? activeColor : undefined} />
      {count ? (
        <Text variant="caption" style={[onMedia, { fontFamily: fontFamily('sans', '600') }]}>
          {short(count)}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Rail({
  card,
  video,
  paused,
  onPause,
}: {
  card: PostCardState;
  video: boolean;
  paused: boolean;
  onPause: (paused: boolean) => void;
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const sound = useVideoSound('reels');
  const { post } = card;
  return (
    <View style={{ width: RAIL_WIDTH, alignItems: 'center', gap: space[2] }}>
      <RailButton
        icon="me-gusta"
        label={t('social.like')}
        count={post.likes ?? undefined}
        active={post.liked}
        activeColor={skin?.accent}
        onPress={() => void card.like()}
      />
      <RailButton
        icon="chat"
        label={t('social.comment')}
        count={post.comments}
        onPress={card.open}
      />
      <RailButton
        icon="compartir"
        label={t('social.share')}
        onPress={() => card.setSheet('share')}
      />
      <RailButton
        icon="guardar"
        label={t('social.savePost')}
        active={post.saved}
        onPress={() => void card.toggleSave()}
      />
      {video ? (
        <>
          <PauseButton paused={paused} onChange={onPause} />
          <SoundButton sound={sound} />
        </>
      ) : null}
    </View>
  );
}

/** Proporción (ancho entre alto) hasta la que una foto o vídeo llena la pantalla sin perder casi nada. */
const FILL_RATIO = 0.85;

/** Difuminado y fuerza del fondo de lo que no llena la pantalla. */
const BACKDROP_BLUR = 40;
const BACKDROP_OPACITY = 0.5;

/**
 * Lo vertical llena la pantalla; lo cuadrado o apaisado se ve entero, sin recortar. En una pantalla
 * ancha (ordenador) lo vertical también se ve entero: llenarla dejaría fuera más de la mitad.
 */
const fills = (media: Post['media'][number], wide: boolean) =>
  !wide && media.width / media.height <= FILL_RATIO;

/** Fotos y vídeo de una publicación, llenando la pantalla; varias fotos se pasan de lado. */
function Media({
  post,
  active,
  width,
  height,
  index,
  onIndex,
  inset,
  onCompleted,
  ad,
}: {
  post: Post;
  /** Es un anuncio: se dice antes que nada. */
  ad: boolean;
  /** La foto que se ve, si hay varias. */
  index: number;
  onIndex: (index: number) => void;
  inset: { top: number; bottom: number };
  active: boolean;
  width: number;
  height: number;
  onCompleted: () => void;
}) {
  const { t } = useTranslation();
  const sound = useVideoSound('reels');
  const total = post.media.length;
  return (
    <ScrollView
      horizontal
      pagingEnabled
      scrollEnabled={total > 1}
      showsHorizontalScrollIndicator={false}
      onMomentumScrollEnd={(e) =>
        width && onIndex(Math.round(e.nativeEvent.contentOffset.x / width))
      }
    >
      {post.media.map((media, i) => (
        <View key={media.id} style={{ width, height }}>
          {/* Lo apaisado se ve entero sobre su propia imagen difuminada, no sobre negro. */}
          {fills(media, width > height) ? null : (
            <MediaImage
              id={media.id}
              poster
              blur={BACKDROP_BLUR}
              style={{ position: 'absolute', width, height, opacity: BACKDROP_OPACITY }}
            />
          )}
          <MediaView
            media={media}
            active={active && i === index}
            muted={!sound.on}
            inset={inset}
            fit={fills(media, width > height) ? 'cover' : 'contain'}
            onCompleted={onCompleted}
            label={[ad && t('social.ads.label'), mediaLabel(t, post, i)].filter(Boolean).join('. ')}
            style={{ width, height }}
          />
        </View>
      ))}
    </ScrollView>
  );
}

/** Una publicación a pantalla completa: la imagen detrás y, encima, autora, texto y acciones. */
export const ReelItem = memo(function ReelItem({
  entry: { post: loaded, ad },
  kept,
  active,
  width,
  height,
  onCompleted,
  onRemoved,
  onAdHidden,
}: {
  entry: FeedEntry;
  /** Cómo quedó cada publicación tocada: la lista desmonta las que se alejan. */
  kept: Map<string, Post>;
  active: boolean;
  width: number;
  height: number;
  onCompleted: (postId: string) => void;
  onRemoved: (postId: string) => void;
  onAdHidden: (adId: string) => void;
}) {
  const { t } = useTranslation();
  const { reduceMotion } = useTheme();
  const timeAgo = useTimeAgo();
  const initial = useMemo(() => kept.get(loaded.id) ?? loaded, [kept, loaded]);
  const card = usePostCard(initial, () => (ad ? onAdHidden(ad.id) : onRemoved(loaded.id)));
  const { post } = card;
  useEffect(() => {
    if (post === loaded) kept.delete(post.id);
    else kept.set(post.id, post);
  }, [kept, post, loaded]);
  const insets = useSafeAreaInsets();
  const [photo, setPhoto] = useState(0);
  const [paused, setPaused] = useState(false);
  /** Con la hoja del anuncio abierta, el vídeo espera. */
  const [shopping, setShopping] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [footHeight, setFootHeight] = useState(0);
  const lastTap = useRef(0);
  const single = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Al pasar a otra, la pausa y el texto abierto no se quedan para cuando se vuelva.
  useEffect(() => {
    if (active) return undefined;
    setPaused(false);
    setExpanded(false);
    return () => clearTimeout(single.current);
  }, [active]);
  useEffect(() => () => clearTimeout(single.current), []);
  const heart = useRef(new Animated.Value(0)).current;
  const completed = useCallback(() => onCompleted(loaded.id), [onCompleted, loaded.id]);

  const video = post.media[photo]?.kind === 'video';
  const onTap = () => {
    const now = Date.now();
    const double = now - lastTap.current < DOUBLE_TAP_MS;
    lastTap.current = double ? 0 : now;
    clearTimeout(single.current);
    if (!double) {
      // Un toque suelto para o sigue el vídeo; se espera por si llega el segundo.
      if (video) single.current = setTimeout(() => setPaused((p) => !p), DOUBLE_TAP_MS);
      return;
    }
    // Dos toques solo dan «me gusta»; para quitarlo está el botón.
    if (!post.liked) void card.like();
    if (reduceMotion) return;
    heart.setValue(0);
    Animated.timing(heart, { toValue: 1, duration: HEART_MS, useNativeDriver: true }).start();
  };

  const playing = active && !paused && !card.sheet && !shopping;
  const sound = post.music
    ? `${post.music.title} · ${post.music.artist}`
    : t('social.originalSound', { name: nameOf(post.author) });
  return (
    <View style={{ width, height }}>
      <Pressable
        accessible={false}
        accessibilityRole="none"
        accessibilityLabel={t('social.doubleTapLike')}
        onPress={onTap}
        style={{ position: 'absolute', width, height }}
      >
        <Media
          post={post}
          ad={!!ad}
          active={playing}
          index={photo}
          onIndex={setPhoto}
          width={width}
          height={height}
          inset={{ top: insets.top + HEADER_MIN_HEIGHT, bottom: footHeight }}
          onCompleted={completed}
        />
      </Pressable>
      <Fade edge="bottom" height={height * (ad ? AD_FOOT_FADE : FOOT_FADE)} />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: (height - HEART_SIZE) / 2,
          left: (width - HEART_SIZE) / 2,
          opacity: heart.interpolate({ inputRange: [0, 0.2, 0.7, 1], outputRange: [0, 1, 1, 0] }),
          transform: [
            { scale: heart.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.1, 1] }) },
          ],
        }}
      >
        <Icon name="me-gusta" solid size={HEART_SIZE} />
      </Animated.View>
      {video && paused ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            width,
            height,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconButton
            icon="reproducir"
            filled
            label={t('social.play')}
            onPress={() => setPaused(false)}
          />
        </View>
      ) : null}
      <View
        pointerEvents="box-none"
        onLayout={(e) => setFootHeight(e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          left: space[4],
          right: space[2],
          bottom: insets.bottom + space[4],
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: space[4],
        }}
      >
        <View pointerEvents="box-none" style={{ flex: 1, gap: space[2] }}>
          {post.media.length > 1 ? (
            <View pointerEvents="none" style={{ flexDirection: 'row', gap: space[1] }}>
              <Dots count={post.media.length} index={photo} />
            </View>
          ) : null}
          {post.aiGenerated ? <Badge label={t('social.aiBadge')} /> : null}
          <PostAuthor card={card} media meta={video ? sound : timeAgo(post.createdAt)} />
          {post.caption ? (
            <RichText
              text={post.caption}
              media
              numberOfLines={expanded ? EXPANDED_LINES : 3}
              onPress={() => setExpanded((open) => !open)}
            />
          ) : null}
          <StatusText
            variant="bodySm"
            style={onMedia}
            message={card.failed ? t('errors.generic') : null}
          />
          {ad ? <AdCard ad={ad} active={active} onSheet={setShopping} onHide={onAdHidden} /> : null}
        </View>
        <Rail card={card} video={video} paused={paused} onPause={setPaused} />
      </View>
      {card.sheets}
    </View>
  );
});
