import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, Share } from 'react-native';

/** Algunos navegadores no saben compartir: ahí se copia, y `copied` es para decirlo. */
const canShare = () => Platform.OS !== 'web' || 'share' in navigator;

/** Compartir un texto con la hoja del móvil. Echarse atrás en ella no es un fallo. */
export function useShare() {
  const [copied, setCopied] = useState(false);
  const share = async (message: string) => {
    if (canShare()) {
      await Share.share({ message }).catch(() => undefined);
      return;
    }
    await Clipboard.setStringAsync(message);
    setCopied(true);
  };
  return { share, copied };
}
