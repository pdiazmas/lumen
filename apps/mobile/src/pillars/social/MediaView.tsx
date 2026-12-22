import type { Media } from '@lumen/contracts';
import type { ImageStyle, StyleProp } from 'react-native';
import { MediaImage } from './MediaImage';
import { SocialVideo } from './SocialVideo';

/** Una foto o un vídeo de Social, según lo que sea. */
export function MediaView({
  media,
  label,
  active = true,
  muted,
  fit,
  onCompleted,
  style,
}: {
  media: Media;
  label: string;
  active?: boolean;
  muted?: boolean;
  /** Fotos: enteras (`contain`) o llenando su hueco. */
  fit?: 'cover' | 'contain';
  /** Vídeos: se ha visto hasta el final. */
  onCompleted?: () => void;
  style?: StyleProp<ImageStyle>;
}) {
  return media.kind === 'video' ? (
    <SocialVideo
      media={media}
      active={active}
      muted={muted}
      label={label}
      onCompleted={onCompleted}
      style={style}
    />
  ) : (
    <MediaImage id={media.id} label={label} fit={fit} style={style} />
  );
}
