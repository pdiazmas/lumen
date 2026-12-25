import type { Post, PostPage, ReelAds } from '@lumen/contracts';
import {
  Button,
  EmptyState,
  Icon,
  Text,
  onMedia,
  size,
  space,
  useTheme,
  colors as palette,
  fontFamily,
} from '@lumen/ui';
import type { IconName } from '@lumen/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePaged } from '@/api/usePaged';
import { BackButton } from '@/shell/BackButton';
import { DarkTheme } from '@/shell/DarkTheme';
import { HEADER_MIN_HEIGHT, ICON_HANG } from '@/shell/Screen';
import { useIsSectionRoot } from '@/shell/useIsSectionRoot';
import { useTimeAgo } from '@/shell/useFormatDate';
import { AdCard } from './AdCard';
import { MediaImage } from './MediaImage';
import { MediaView } from './MediaView';
import { PostAuthor, usePostCard, type PostCardState } from './PostCard';
import { nameOf } from './profileName';
import { NO_ADS, withAds, type FeedEntry } from './reelAds';
import { RichText } from './RichText';
import { useViewTracker } from './useViewTracker';

/** Dos toques seguidos en menos de este tiempo son un «me gusta». */
const DOUBLE_TAP_MS = 280;
const HEART_SIZE = 96;
const HEART_MS = 520;
/** Ancho de la columna de acciones, a la derecha. */
const RAIL_WIDTH = size.touch + space[2];

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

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
          {compact.format(count)}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Rail({ card }: { card: PostCardState }) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const { post } = card;
  return (
    <View style={{ width: RAIL_WIDTH, alignItems: 'center', gap: space[2] }}>
      <RailButton
        icon="me-gusta"
        label={t('social.like')}
        count={post.likes ?? undefined}
        active={post.liked}
        activeColor={skin?.accent}
        onPress={() => void card.like().catch(() => undefined)}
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
        onPress={() => void card.toggleSave().catch(() => undefined)}
      />
    </View>
  );
}

/** Proporción (ancho entre alto) hasta la que una foto o vídeo llena la pantalla sin perder casi nada. */
const FILL_RATIO = 0.85;

/** Difuminado y fuerza del fondo de lo que no llena la pantalla. */
const BACKDROP_BLUR = 40;
const BACKDROP_OPACITY = 0.5;

/** Lo vertical llena la pantalla; lo cuadrado o apaisado se ve entero, sin recortar. */
const fills = (media: Post['media'][number]) => media.width / media.height <= FILL_RATIO;

/** Fotos y vídeo de una publicación, llenando la pantalla; varias fotos se pasan de lado. */
function Media({
  post,
  active,
  width,
  height,
  onCompleted,
}: {
  post: Post;
  active: boolean;
  width: number;
  height: number;
  onCompleted: () => void;
}) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const total = post.media.length;
  return (
    <ScrollView
      horizontal
      pagingEnabled
      scrollEnabled={total > 1}
      showsHorizontalScrollIndicator={false}
      onMomentumScrollEnd={(e) =>
        width && setIndex(Math.round(e.nativeEvent.contentOffset.x / width))
      }
    >
      {post.media.map((media, i) => (
        <View key={media.id} style={{ width, height }}>
          {/* Lo apaisado se ve entero sobre su propia imagen difuminada, no sobre negro. */}
          {fills(media) ? null : (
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
            muted={false}
            fit={fills(media) ? 'cover' : 'contain'}
            onCompleted={onCompleted}
            label={
              media.kind === 'video'
                ? t('social.reelOf', { name: nameOf(post.author) })
                : t('social.photoOf', { index: i + 1, total })
            }
            style={{ width, height }}
          />
        </View>
      ))}
    </ScrollView>
  );
}

/** Una publicación a pantalla completa: la imagen detrás y, encima, autora, texto y acciones. */
const FeedItem = memo(function FeedItem({
  entry: { post: initial, ad },
  active,
  width,
  height,
  onCompleted,
  onRemoved,
  onAdHidden,
}: {
  entry: FeedEntry;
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
  const card = usePostCard(initial, () => (ad ? onAdHidden(ad.id) : onRemoved(initial.id)));
  const { post } = card;
  const lastTap = useRef(0);
  const heart = useRef(new Animated.Value(0)).current;
  const completed = useCallback(() => onCompleted(initial.id), [onCompleted, initial.id]);

  const onTap = () => {
    const now = Date.now();
    const double = now - lastTap.current < DOUBLE_TAP_MS;
    lastTap.current = double ? 0 : now;
    if (!double) return;
    // Dos toques solo dan «me gusta»; para quitarlo está el botón.
    if (!post.liked) void card.like().catch(() => undefined);
    if (reduceMotion) return;
    heart.setValue(0);
    Animated.timing(heart, { toValue: 1, duration: HEART_MS, useNativeDriver: true }).start();
  };

  const sound = post.music
    ? `${post.music.title} · ${post.music.artist}`
    : t('social.originalSound', { name: nameOf(post.author) });
  const video = post.media[0]?.kind === 'video';
  return (
    <View style={{ width, height }}>
      <Pressable
        accessible={false}
        accessibilityRole="none"
        accessibilityLabel={t('social.doubleTapLike')}
        onPress={onTap}
        style={{ position: 'absolute', width, height }}
      >
        <Media post={post} active={active} width={width} height={height} onCompleted={completed} />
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
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: space[4],
          right: space[2],
          bottom: space[4],
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: space[4],
        }}
      >
        <View pointerEvents="box-none" style={{ flex: 1, gap: space[2] }}>
          <PostAuthor card={card} meta={video ? sound : timeAgo(post.createdAt)} />
          {post.caption ? <RichText text={post.caption} numberOfLines={3} style={onMedia} /> : null}
          {ad ? <AdCard ad={ad} active={active} onHide={onAdHidden} /> : null}
        </View>
        <Rail card={card} />
      </View>
      {card.sheets}
    </View>
  );
});

/** Lo que se espera a los anuncios antes de empezar sin ellos. */
const ADS_WAIT_MS = 1500;

/**
 * Feed a pantalla completa (SOC-05, SOC-11): una publicación por pantalla, se pasa deslizando hacia
 * arriba, dos toques dan «me gusta» y tirar hacia abajo al principio recarga. Lo que se mira cuenta
 * para las recomendaciones de «Para ti».
 */
export function ImmersiveFeed({
  title,
  load,
  loadAds,
  empty,
  actions,
  tabs,
}: {
  title: string;
  /** Pestañas de texto en la cabecera, junto al título (Reels: Para ti y Siguiendo). */
  tabs?: {
    items: { key: string; label: string }[];
    active: string;
    onChange: (key: string) => void;
  };
  load: (cursor: string | null) => Promise<PostPage>;
  /** Anuncios que se intercalan; tiene que ser estable. Sin ella, el feed no lleva. */
  loadAds?: () => Promise<ReelAds>;
  empty: { title: string; text?: string };
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { skin } = useTheme();
  const root = useIsSectionRoot();
  const [ads, setAds] = useState(NO_ADS);
  const [hiddenAds, setHiddenAds] = useState<ReadonlySet<string>>(new Set());
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      // Llegan con la primera página: si entraran después, moverían lo que ya se está viendo. Si
      // tardan, el feed empieza sin ellos.
      const [page, fresh] = await Promise.all([
        load(cursor),
        cursor || !loadAds
          ? null
          : Promise.race([
              loadAds().catch(() => NO_ADS),
              new Promise<ReelAds>((resolve) => setTimeout(() => resolve(NO_ADS), ADS_WAIT_MS)),
            ]),
      ]);
      if (fresh) setAds(fresh);
      return { items: page.posts, next: page.next };
    },
    [load, loadAds],
  );
  const { items, setItems, loaded, failed, busy, reload, more } = usePaged<Post>(fetchPage);
  // Hasta que se mide el hueco se usa la ventana: la primera publicación no espera a la medida.
  const window = useWindowDimensions();
  const [frame, setFrame] = useState({ width: window.width, height: window.height });
  const [active, setActive] = useState(0);
  const tracker = useViewTracker();
  const { show } = tracker;
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
      const first = viewableItems[0];
      if (first?.index != null) setActive(first.index);
    },
    [],
  );
  const entries = useMemo(() => withAds(items, ads, hiddenAds), [items, ads, hiddenAds]);
  const current = entries[active];
  const activeKey = current?.key;
  const activePost = current && !current.ad ? current.post.id : null;
  useEffect(() => {
    if (activeKey) show(activePost);
  }, [activeKey, activePost, show]);
  const hideAd = useCallback(
    (adId: string) => setHiddenAds((hidden) => new Set(hidden).add(adId)),
    [],
  );
  const removed = useCallback(
    (postId: string) => setItems((current) => current.filter((p) => p.id !== postId)),
    [setItems],
  );
  return (
    <DarkTheme>
      <Backdrop onLayout={setFrame}>
        {/* Sin publicaciones, el aviso va debajo de la cabecera, no encima. */}
        {items.length ? null : (
          <View
            style={{
              height: insets.top + HEADER_MIN_HEIGHT,
            }}
          />
        )}
        {failed ? (
          <EmptyState
            icon="video"
            title={t('social.loadFailed')}
            action={<Button label={t('common.retry')} variant="ghost" onPress={reload} />}
          />
        ) : null}
        {loaded && !items.length ? <EmptyState icon="video" {...empty} /> : null}
        {items.length ? (
          <FlatList
            data={entries}
            keyExtractor={(entry) => entry.key}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            // Solo se pintan la publicación a la vista y sus vecinas: el vídeo y la memoria lo notan.
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            getItemLayout={(_data, index) => ({
              length: frame.height,
              offset: frame.height * index,
              index,
            })}
            onEndReached={more}
            onEndReachedThreshold={2}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={VIEWABILITY}
            refreshControl={
              <RefreshControl
                refreshing={busy && loaded}
                onRefresh={reload}
                tintColor={onMedia.color}
              />
            }
            renderItem={({ item, index }) => (
              <FeedItem
                entry={item}
                active={index === active}
                width={frame.width}
                height={frame.height}
                onCompleted={tracker.completed}
                onRemoved={removed}
                onAdHidden={hideAd}
              />
            )}
          />
        ) : null}
        <Fade edge="top" height={insets.top + HEADER_MIN_HEIGHT} />
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: insets.top,
            left: 0,
            right: 0,
            minHeight: HEADER_MIN_HEIGHT,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: space[4],
          }}
        >
          {root ? null : (
            <View style={{ marginLeft: -ICON_HANG }}>
              <BackButton />
            </View>
          )}
          <Text
            variant={root ? 'titleLg' : 'titleSm'}
            accessibilityRole="header"
            // Con pestañas al lado, el título y ellas comparten una fila: crecen hasta donde caben.
            maxFontSizeMultiplier={tabs ? HEADER_FONT_SCALE_MAX : undefined}
            numberOfLines={1}
            style={[
              onMedia,
              tabs ? null : { flex: 1 },
              // Órbita: el título de la sección va en la letra de titulares, a 22.
              root && skin ? { fontFamily: skin.display, fontSize: 22, lineHeight: 28 } : null,
            ]}
          >
            {title}
          </Text>
          {tabs ? (
            <View
              accessibilityRole="tablist"
              style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', gap: space[1] }}
            >
              {tabs.items.map((tab) => {
                const selected = tab.key === tabs.active;
                return (
                  <Pressable
                    key={tab.key}
                    accessibilityRole="tab"
                    accessibilityLabel={tab.label}
                    accessibilityState={{ selected }}
                    onPress={() => tabs.onChange(tab.key)}
                    style={{
                      minHeight: size.touch,
                      justifyContent: 'center',
                      paddingHorizontal: 10,
                      opacity: selected ? 1 : 0.75,
                      borderBottomWidth: 2,
                      borderBottomColor: selected ? onMedia.color : 'transparent',
                    }}
                  >
                    <Text
                      variant="label"
                      maxFontSizeMultiplier={HEADER_FONT_SCALE_MAX}
                      numberOfLines={1}
                      style={onMedia}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {actions ? <View style={{ marginRight: -ICON_HANG }}>{actions}</View> : null}
        </View>
      </Backdrop>
    </DarkTheme>
  );
}

const VIEWABILITY = { itemVisiblePercentThreshold: 60 };
/** Tope de letra grande en la cabecera con pestañas: por encima, el título pisa las pestañas. */
const HEADER_FONT_SCALE_MAX = 1.3;
/** Franjas finas de más a menos oscuras: un degradado suave sin dependencias nuevas. */
const FADE_STRIPS = 16;
const FADE_MAX = 0.6;
const FADE_STEPS = Array.from(
  { length: FADE_STRIPS },
  (_, i) => FADE_MAX * ((FADE_STRIPS - i) / FADE_STRIPS) ** 2,
);

/** Parte de abajo de la publicación que se oscurece bajo el autor y el texto. */
const FOOT_FADE = 0.4;
/** Con el producto debajo, el autor y el texto quedan más arriba. */
const AD_FOOT_FADE = 0.6;

/** Oscurece un borde de la foto para que lo que va encima (título, autor, texto) se lea. */
export function Fade({ edge, height }: { edge: 'top' | 'bottom'; height: number }) {
  const { colors } = useTheme();
  const steps = edge === 'top' ? FADE_STEPS : [...FADE_STEPS].reverse();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', [edge]: 0, left: 0, right: 0 }}>
      {steps.map((opacity) => (
        <View
          key={opacity}
          style={{
            height: height / FADE_STRIPS,
            backgroundColor: colors.surface0,
            opacity,
          }}
        />
      ))}
    </View>
  );
}

/** Fondo oscuro que mide el hueco de cada publicación. */
function Backdrop({
  children,
  onLayout,
}: {
  children: ReactNode;
  onLayout: (frame: { width: number; height: number }) => void;
}) {
  return (
    <View
      // Vídeo a pantalla completa: siempre sobre negro, con cualquier tema.
      style={{ flex: 1, backgroundColor: palette.dark.surface0 }}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        onLayout({ width, height });
      }}
    >
      {children}
    </View>
  );
}
