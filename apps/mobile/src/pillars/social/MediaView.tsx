import type { Media } from '@lumen/contracts';
import type { ImageStyle, StyleProp } from 'react-native';
import { MediaImage } from './MediaImage';
import { SocialVideo, type VideoProps } from './SocialVideo';

/** Una foto o un vídeo de Social, según lo que sea. */
export function MediaView({
  media,
  label,
  fit,
  style,
  ...video
}: VideoProps & {
  media: Media;
  label: string;
  style?: StyleProp<ImageStyle>;
}) {
  return media.kind === 'video' ? (
    <SocialVideo media={media} label={label} fit={fit} style={style} {...video} />
  ) : (
    <MediaImage id={media.id} label={label} fit={fit} style={style} />
  );
}
