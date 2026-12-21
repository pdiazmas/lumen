import { useEffect, useState } from 'react';
import { useSession } from '@/state/session';
import { mediaUrl } from './mediaUrl';

/** En el navegador no se pueden poner cabeceras: se baja con la sesión y se usa en local. */
export function useMediaSource(id: string, poster = false) {
  const token = useSession((s) => s.tokens?.accessToken);
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    if (!token) return;
    let local: string | null = null;
    let cancelled = false;
    void fetch(mediaUrl(id, poster), { headers: { Authorization: `Bearer ${token}` } })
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
  }, [id, poster, token]);
  return uri ? { uri, headers: undefined } : null;
}
