import { Platform, Share } from 'react-native';
import { useCopy } from './useCopy';

/** Algunos navegadores no saben compartir: ahí se copia, y `copied` es para decirlo. */
const canShare = () => Platform.OS !== 'web' || 'share' in navigator;

/** Compartir un texto con la hoja del móvil. Echarse atrás en ella no es un fallo. */
export function useShare() {
  const { copy, copied } = useCopy();
  const share = async (message: string) => {
    if (canShare()) {
      await Share.share({ message }).catch(() => undefined);
      return;
    }
    await copy(message);
  };
  return { share, copied };
}
