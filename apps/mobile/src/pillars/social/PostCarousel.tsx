import type { Post } from '@lumen/contracts';
import { Text, fontFamily, onMedia, radius, space, useTheme } from '@lumen/ui';
import type { TFunction } from 'i18next';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { useScreenMargin } from '@/shell/Screen';
import { useIsDesktop } from '@/shell/useLayout';
import { useOnScreen } from '@/shell/useOnScreen';
import { MediaView } from './MediaView';
import { nameOf } from './profileName';
import { useVideoSound } from './sound';
import { PauseButton, SoundButton } from './VideoButtons';

const DOT = 6;

/** Alto de una foto vertical respecto a su ancho (4:5). */
const PORTRAIT_RATIO = 5 / 4;

/** Qué se ve en cada foto o vídeo de una publicación, para el lector de pantalla. */
export const mediaLabel = (t: TFunction, post: Post, index: number) => {
  const name = nameOf(post.author);
  const media = post.media[index];
  const what =
    media?.kind === 'video'
      ? t('social.reelOf', { name })
      : post.media.length > 1
        ? t('social.photoOfBy', { index: index + 1, total: post.media.length, name })
        : t('social.photoBy', { name });
  return media?.alt ? `${what}. ${media.alt}` : what;
};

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

/** Fotos del carrusel, deslizables (SOC-04). */
export function PostCarousel({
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
