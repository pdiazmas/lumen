import { Text, radius, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AuthedImage } from '@/media/AuthedImage';
import { productPhotoUrl } from './api';

/** Lo que enseñó quien compró al reclamar o al devolver, entero: el detalle es lo que se discute. */
export function ClaimPhotos({ ids }: { ids: string[] }) {
  const { t } = useTranslation();
  if (!ids.length) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label">{t('tienda.photosSent')}</Text>
      {ids.map((id, i) => (
        <AuthedImage
          key={id}
          url={productPhotoUrl(id)}
          label={t('tienda.claimPhotoOf', { n: i + 1 })}
          fit="contain"
          style={{ width: '100%', aspectRatio: 1, borderRadius: radius.md }}
        />
      ))}
    </View>
  );
}
