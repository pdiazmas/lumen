import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { API_URL } from '@/api/client';
import { useSession } from '@/state/session';

export interface MediaImageProps {
  id: string;
  label?: string;
  style?: StyleProp<ImageStyle>;
}

export const mediaUrl = (id: string) => `${API_URL}/v1/social/media/${encodeURIComponent(id)}`;

/** Foto de Social: se pide con la sesión en la cabecera, nunca con el token en la dirección. */
export function MediaImage({ id, label, style }: MediaImageProps) {
  const token = useSession((s) => s.tokens?.accessToken);
  return (
    <Image
      source={{ uri: mediaUrl(id), headers: token ? { Authorization: `Bearer ${token}` } : {} }}
      accessible={!!label}
      accessibilityLabel={label}
      resizeMode="cover"
      style={style}
    />
  );
}
