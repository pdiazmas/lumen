import { Badge, IconButton, radius, space } from '@lumen/ui';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { AuthedImage } from '@/media/AuthedImage';
import { productPhotoUrl } from './api';

/** Las fotos de un producto, de lado a lado, con cuál se está viendo. */
export function PhotoPager({ photoIds, name }: { photoIds: string[]; name: string }) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const total = photoIds.length;
  const show = (next: number) => scroll.current?.scrollTo({ x: next * width });
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden' }}
    >
      <ScrollView
        ref={scroll}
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
      {total > 1 ? (
        // También se pasan tocando, sin tener que arrastrar.
        <View
          style={{
            position: 'absolute',
            right: space[2],
            bottom: space[2],
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[1],
          }}
        >
          <IconButton
            icon="atras"
            filled
            label={t('tienda.photoBefore')}
            disabled={page === 0}
            onPress={() => show(page - 1)}
          />
          <Badge
            label={`${page + 1}/${total}`}
            accessibilityLabel={t('tienda.photoOf', { n: page + 1, total })}
          />
          <IconButton
            icon="siguiente"
            filled
            label={t('tienda.photoNext')}
            disabled={page === total - 1}
            onPress={() => show(page + 1)}
          />
        </View>
      ) : null}
    </View>
  );
}
