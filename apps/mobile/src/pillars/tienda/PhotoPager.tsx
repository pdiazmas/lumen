import { Badge, radius, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { AuthedImage } from '@/media/AuthedImage';
import { productPhotoUrl } from './api';

/** Las fotos de un producto, de lado a lado, con cuál se está viendo. */
export function PhotoPager({ photoIds, name }: { photoIds: string[]; name: string }) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden' }}
    >
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => {
          if (width) setPage(Math.round(e.nativeEvent.contentOffset.x / width));
        }}
      >
        {photoIds.map((id, i) => (
          <AuthedImage
            key={id}
            url={productPhotoUrl(id)}
            label={t('tienda.photo', { name, n: i + 1 })}
            style={{ width, height: '100%' }}
          />
        ))}
      </ScrollView>
      {photoIds.length > 1 ? (
        <View style={{ position: 'absolute', right: space[3], bottom: space[3] }}>
          <Badge label={`${page + 1}/${photoIds.length}`} />
        </View>
      ) : null}
    </View>
  );
}
