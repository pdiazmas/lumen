import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { useSession } from '@/state/session';
import { mediaUrl, type MediaImageProps } from './MediaImage';

/** En el navegador la imagen no admite cabeceras: se baja con la sesión y se muestra en local. */
export function MediaImage({ id, label, style }: MediaImageProps) {
  const token = useSession((s) => s.tokens?.accessToken);
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    if (!token) return;
    let local: string | null = null;
    let cancelled = false;
    void fetch(mediaUrl(id), { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        local = URL.createObjectURL(blob);
        setUri(local);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (local) URL.revokeObjectURL(local);
    };
  }, [id, token]);
  return (
    <Image
      source={uri ? { uri } : undefined}
      accessible={!!label}
      accessibilityLabel={label}
      resizeMode="cover"
      style={style}
    />
  );
}
