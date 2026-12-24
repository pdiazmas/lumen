import type { ImageStyle, StyleProp } from 'react-native';
import { AuthedImage } from '@/media/AuthedImage';
import { mediaUrl, type Poster } from './mediaUrl';

export interface MediaImageProps {
  id: string;
  label?: string;
  /** Miniatura: la portada si es un vídeo, la propia foto si no. `completa`, sin reducir. */
  poster?: Poster;
  fit?: 'cover' | 'contain';
  blur?: number;
  style?: StyleProp<ImageStyle>;
}

/** Foto de Social, pedida con la sesión. */
export function MediaImage({ id, label, poster, fit, blur, style }: MediaImageProps) {
  return (
    <AuthedImage url={mediaUrl(id, poster)} label={label} fit={fit} blur={blur} style={style} />
  );
}
