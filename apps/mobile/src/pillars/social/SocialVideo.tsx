import type { Media } from '@lumen/contracts';
import { Text, space, useTheme } from '@lumen/ui';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { usePreferences } from '@/state/preferences';
import { useMediaSource } from './mediaUrl';

const caption = {
  color: '#fff',
  textShadowColor: 'rgba(0,0,0,0.8)',
  textShadowRadius: 4,
  textAlign: 'center' as const,
};

/**
 * Vídeo de Social en bucle, con su texto encima y los subtítulos al pie (SOC-05, SOC-06). Con
 * «Reducir movimiento» no empieza solo: se reproduce con los controles del sistema (TRV-10).
 */
export function SocialVideo({
  media,
  active,
  muted = true,
  label,
  style,
}: {
  media: Media;
  /** Solo se reproduce el que está a la vista. */
  active: boolean;
  /** En el feed empieza sin sonido; en Reels e historias, con sonido. */
  muted?: boolean;
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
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
    const subscription = player.addListener('timeUpdate', ({ currentTime }) =>
      setMs(currentTime * 1000),
    );
    return () => subscription.remove();
  }, [player]);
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
