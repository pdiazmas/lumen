import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { useMediaSource } from './localMedia';

export interface MediaImageProps {
  id: string;
  label?: string;
  /** Miniatura: la portada si es un vídeo, la propia foto si no. */
  poster?: boolean;
  style?: StyleProp<ImageStyle>;
}

/** Foto de Social, pedida con la sesión (en web, bajada antes con ella). */
export function MediaImage({ id, label, poster, style }: MediaImageProps) {
  const source = useMediaSource(id, poster);
  return (
    <Image
      source={source ?? undefined}
      accessible={!!label}
      accessibilityLabel={label}
      resizeMode="cover"
      style={style}
    />
  );
}
