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
  style,
}: {
  media: Media;
  label: string;
  active?: boolean;
  muted?: boolean;
  style?: StyleProp<ImageStyle>;
}) {
  return media.kind === 'video' ? (
    <SocialVideo media={media} active={active} muted={muted} label={label} style={style} />
  ) : (
    <MediaImage id={media.id} label={label} style={style} />
  );
}
