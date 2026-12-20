import type { Media } from '@lumen/contracts';
import { Text, space } from '@lumen/ui';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useMediaSource } from './localMedia';

const caption = {
  color: '#fff',
  textShadowColor: 'rgba(0,0,0,0.8)',
  textShadowRadius: 4,
  textAlign: 'center' as const,
};

/** Vídeo de Social en bucle, con su texto encima y los subtítulos al pie (SOC-05, SOC-06). */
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
    if (active) player.play();
    else player.pause();
  }, [active, player]);
  useEffect(() => {
    const subscription = player.addListener('timeUpdate', ({ currentTime }) =>
      setMs(currentTime * 1000),
    );
    return () => subscription.remove();
  }, [player]);
  const cue = media.subtitles.find((c) => ms >= c.startMs && ms < c.endMs);
  return (
    <View style={style}>
      <VideoView
        player={player}
        accessibilityLabel={label}
        contentFit="cover"
        nativeControls={false}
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
