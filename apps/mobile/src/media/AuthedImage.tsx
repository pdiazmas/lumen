import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { useAuthedSource } from './authedSource';

export interface AuthedImageProps {
  url: string;
  label?: string;
  style?: StyleProp<ImageStyle>;
}

/** Foto del servidor pedida con la sesión (en web, bajada antes con ella). */
export function AuthedImage({ url, label, style }: AuthedImageProps) {
  const source = useAuthedSource(url);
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
