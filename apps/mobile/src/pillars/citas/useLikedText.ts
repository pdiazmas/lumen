import type { LikedItem } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';

/** Lo que le gustó de tu perfil, en una frase (m-cit-match), o null si fue el perfil entero. */
export function useLikedText() {
  const { t } = useTranslation();
  return (name: string, item: LikedItem | null) => {
    if (!item) return null;
    return item.kind === 'respuesta'
      ? t('citas.likedAnswer', { name, prompt: t(`citas.prompts.${item.prompt}`) })
      : t('citas.likedPhoto', { name });
  };
}
