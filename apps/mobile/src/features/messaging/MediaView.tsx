import { useVideoPlayer, VideoView } from 'expo-video';
import { Image } from 'react-native';

interface MediaViewProps {
  uri: string;
  video: boolean;
  label: string;
  /** Ancho entre alto; sin él, vertical. */
  ratio?: number;
}

function Video({ uri, label, ratio }: Omit<MediaViewProps, 'video'>) {
  const player = useVideoPlayer(uri, (p) => p.play());
  return (
    <VideoView
      player={player}
      accessibilityLabel={label}
      style={{ width: '100%', aspectRatio: ratio }}
    />
  );
}

/** Foto o vídeo de un chat a todo el ancho, dentro de la app: no se pasa a otras. */
export function MediaView({ uri, video, label, ratio = 3 / 4 }: MediaViewProps) {
  if (video) return <Video uri={uri} label={label} ratio={ratio} />;
  return (
    <Image
      source={{ uri }}
      accessibilityLabel={label}
      style={{ width: '100%', aspectRatio: ratio }}
      resizeMode="contain"
    />
  );
}
