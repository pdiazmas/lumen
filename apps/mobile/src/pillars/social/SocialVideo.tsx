import type { Media } from '@lumen/contracts';
import { IconButton, Text, onMedia, space, useTheme } from '@lumen/ui';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { usePreferences } from '@/state/preferences';
import { MediaImage } from './MediaImage';
import { useMediaSource } from './mediaUrl';

const caption = { ...onMedia, textAlign: 'center' as const };

interface SocialVideoProps {
  media: Media;
  /** Solo se reproduce el que está a la vista. */
  active: boolean;
  /** En el feed empieza sin sonido; en Reels e historias, con sonido. */
  muted?: boolean;
  label: string;
  /** Se ha visto hasta el final (cuenta para las recomendaciones). */
  onCompleted?: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Con «Ahorro de datos» (NFR-18) se ve la portada y el vídeo no se descarga hasta pulsar
 * reproducir; después se comporta como siempre.
 */
export function SocialVideo(props: SocialVideoProps) {
  const { t } = useTranslation();
  const dataSaver = usePreferences((s) => s.dataSaver);
  const [requested, setRequested] = useState(false);
  if (!dataSaver || requested) return <VideoPlayer {...props} />;
  return (
    <View style={[props.style, { alignItems: 'center', justifyContent: 'center' }]}>
      <MediaImage
        id={props.media.id}
        poster
        label={props.label}
        style={{ position: 'absolute', width: '100%', height: '100%' }}
      />
      <IconButton icon="reproducir" label={t('social.play')} onPress={() => setRequested(true)} />
    </View>
  );
}

/**
 * Vídeo de Social en bucle, con su texto encima y los subtítulos al pie (SOC-05, SOC-06). Con
 * «Reducir movimiento» no empieza solo: se reproduce con los controles del sistema (TRV-10).
 */
/** Margen para dar un vídeo por visto: el aviso de tiempo llega cada cuarto de segundo. */
const END_SLACK_MS = 400;

function VideoPlayer({ media, active, muted = true, label, onCompleted, style }: SocialVideoProps) {
  const { reduceMotion } = useTheme();
  const captions = usePreferences((s) => s.accessibility.captions);
  const source = useMediaSource(media.id);
  const [ms, setMs] = useState(0);
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);
  useEffect(() => {
    if (active && !reduceMotion) player.play();
    else player.pause();
  }, [active, reduceMotion, player]);
  useEffect(() => {
    const subscription = player.addListener('timeUpdate', ({ currentTime }) => {
      const now = currentTime * 1000;
      setMs(now);
      if (media.durationMs && now >= media.durationMs - END_SLACK_MS) onCompleted?.();
    });
    return () => subscription.remove();
  }, [player, media.durationMs, onCompleted]);
  const cue = captions ? media.subtitles.find((c) => ms >= c.startMs && ms < c.endMs) : undefined;
  return (
    <View style={style}>
      <VideoView
        player={player}
        accessibilityLabel={label}
        contentFit="cover"
        nativeControls={reduceMotion}
        style={{ width: '100%', height: '100%' }}
      />
      {media.overlay ? (
        <Text
          variant="titleMd"
          style={[
            caption,
            { position: 'absolute', top: space[6], left: space[4], right: space[4] },
          ]}
        >
          {media.overlay}
        </Text>
      ) : null}
      {cue ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            caption,
            { position: 'absolute', bottom: space[6], left: space[4], right: space[4] },
          ]}
        >
          {cue.text}
        </Text>
      ) : null}
    </View>
  );
}
