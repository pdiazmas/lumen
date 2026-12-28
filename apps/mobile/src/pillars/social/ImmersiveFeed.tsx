import type { Post, PostPage, ReelAds } from '@lumen/contracts';
import {
  announce,
  Button,
  EmptyState,
  StatusText,
  colors as palette,
  onMedia,
  space,
} from '@lumen/ui';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FlatList,
  Platform,
  RefreshControl,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePaged } from '@/api/usePaged';
import { Loading } from '@/shell/Loading';
import { HEADER_MIN_HEIGHT } from '@/shell/Screen';
import { useDeletedPosts } from './deletedPosts';
import { useQuietedAuthor } from './quietedAuthors';
import { Fade } from './Fade';
import { ImmersiveHeader, type HeaderTabs } from './ImmersiveHeader';
import { NO_ADS, withAds } from './reelAds';
import { ReelItem } from './ReelItem';
import { useViewTracker } from './useViewTracker';

/** Publicaciones que quedan por ver cuando se pide la página siguiente. */
const NEAR_END = 2;
/** Lo que se espera a los anuncios antes de empezar sin ellos. */
const ADS_WAIT_MS = 1500;
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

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
  tabs?: HeaderTabs;
  load: (cursor: string | null) => Promise<PostPage>;
  /** Anuncios que se intercalan; tiene que ser estable. Sin ella, el feed no lleva. */
  loadAds?: () => Promise<ReelAds>;
  empty: { title: string; text?: string };
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [ads, setAds] = useState(NO_ADS);
  const [hiddenAds, setHiddenAds] = useState<ReadonlySet<string>>(new Set());
  const [kept] = useState(() => new Map<string, Post>());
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
      // Recién pedidas, mandan las del servidor.
      if (!cursor) kept.clear();
      return { items: page.posts, next: page.next };
    },
    [load, loadAds, kept],
  );
  const paged = usePaged<Post>(fetchPage);
  const { items: all, setItems, loaded, failed, refreshing, reload, more } = paged;
  useQuietedAuthor((id) => setItems((now) => now.filter((p) => p.author.accountId !== id)));
  const deleted = useDeletedPosts();
  const items = useMemo(() => all.filter((post) => !deleted.has(post.id)), [all, deleted]);
  // Hasta que se mide el hueco se usa la ventana: la primera publicación no espera a la medida.
  const window = useWindowDimensions();
  const [frame, setFrame] = useState({ width: window.width, height: window.height, start: 0 });
  const seen = useRef(0);
  // Tapada por otra pantalla mide cero: con eso la lista volvería al principio. Y con el teclado
  // abierto encoge solo un rato: empezar de nuevo cerraría la hoja en la que se escribe.
  const measure = useCallback(({ width, height }: { width: number; height: number }) => {
    // En la web no hay teclado que la encoja, ni forma de preguntarlo.
    const typing = Platform.OS !== 'web' && TextInput.State.currentlyFocusedInput();
    if (!height || typing) return;
    // Al volver de otra pantalla mide lo mismo: cambiar el principio la haría saltar.
    setFrame((now) =>
      now.width === width && now.height === height ? now : { width, height, start: seen.current },
    );
  }, []);
  const [active, setActive] = useState(0);
  const tracker = useViewTracker();
  const { show } = tracker;
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
      const first = viewableItems[0];
      if (first?.index == null) return;
      seen.current = first.index;
      setActive(first.index);
    },
    [],
  );
  const entries = useMemo(() => withAds(items, ads, hiddenAds), [items, ads, hiddenAds]);
  const current = entries[active];
  // La lista solo avisa del final una vez: si aquella página falló, se vuelve a pedir al avanzar.
  const nearEnd = active >= entries.length - NEAR_END;
  useEffect(() => {
    if (nearEnd) more();
    // Solo al pasar de publicación: `more` cambia con cada página y encadenaría peticiones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, nearEnd]);
  const activeKey = current?.key;
  const activePost = current && !current.ad ? current.post.id : null;
  useEffect(() => {
    if (activeKey) show(activePost);
  }, [activeKey, activePost, show]);
  const hideAd = useCallback(
    (adId: string) => {
      setHiddenAds((hidden) => new Set(hidden).add(adId));
      announce(t('social.ads.hidden'));
    },
    [t],
  );
  const removed = useCallback(
    (postId: string) => setItems((current) => current.filter((p) => p.id !== postId)),
    [setItems],
  );
  return (
    <Backdrop onLayout={measure}>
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
      {!loaded && !failed ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Loading color={onMedia.color} />
        </View>
      ) : null}
      {loaded && !items.length ? <EmptyState icon="video" {...empty} /> : null}
      {items.length ? (
        <FlatList
          // Al girar o cambiar el tamaño de la ventana empieza de nuevo en la misma publicación:
          // recolocada, la lista se quedaba entre dos.
          key={`${frame.width}x${frame.height}`}
          initialScrollIndex={frame.start}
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
            <RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={onMedia.color} />
          }
          renderItem={({ item, index }) => (
            <ReelItem
              entry={item}
              kept={kept}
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
      {paged.stale || (paged.moreFailed && active === entries.length - 1) ? (
        <View
          style={{
            position: 'absolute',
            top: insets.top + HEADER_MIN_HEIGHT,
            left: space[4],
            right: space[4],
            alignItems: 'center',
          }}
        >
          <StatusText
            style={onMedia}
            message={t(paged.stale ? 'common.stale' : 'common.moreFailed')}
          />
          <Button
            label={t('common.retry')}
            variant="secondary"
            small
            onPress={paged.stale ? reload : more}
          />
        </View>
      ) : null}
      <ImmersiveHeader title={title} tabs={tabs} actions={actions} />
    </Backdrop>
  );
}
