import type { Post } from '@lumen/contracts';
import { Icon, onMedia, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useScreenMargin } from '@/shell/Screen';
import { MediaImage } from './MediaImage';
import { mediaLabel } from './PostCarousel';

const COLUMNS = 3;
const GAP = 2;

/** Cuadrícula de tres columnas: perfil, etiqueta y guardados. */
export function PhotoGrid({ posts }: { posts: Post[] }) {
  const { t } = useTranslation();
  const margin = useScreenMargin();
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const side = width ? (width - GAP * (COLUMNS - 1)) / COLUMNS : 0;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      // De borde a borde de la pantalla, como un carrete de fotos.
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: GAP,
        marginHorizontal: -margin,
      }}
    >
      {posts.map((post) => {
        const cover = post.media[0];
        return (
          <Pressable
            key={post.id}
            accessibilityRole="button"
            accessibilityLabel={[mediaLabel(t, post, 0), post.caption].filter(Boolean).join('. ')}
            onPress={() =>
              router.push({ pathname: '/social/publicacion/[id]', params: { id: post.id } })
            }
            style={{ width: side, height: side, backgroundColor: colors.surface1 }}
          >
            {cover ? (
              <MediaImage id={cover.id} poster style={{ width: '100%', height: '100%' }} />
            ) : null}
            {post.media.length > 1 || cover?.kind === 'video' ? (
              <View style={{ position: 'absolute', top: space[2], right: space[2] }}>
                <Icon
                  name={cover?.kind === 'video' ? 'reproducir' : 'copiar'}
                  size={18}
                  solid={cover?.kind === 'video'}
                  color={onMedia.color}
                />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Huecos de la cuadrícula mientras carga. */
export function GridSkeleton() {
  const margin = useScreenMargin();
  const { colors } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ gap: GAP, marginHorizontal: -margin }}
    >
      {Array.from({ length: COLUMNS }, (_row, row) => (
        <View key={row} style={{ flexDirection: 'row', gap: GAP }}>
          {Array.from({ length: COLUMNS }, (_cell, cell) => (
            <View
              key={cell}
              style={{ flex: 1, aspectRatio: 1, backgroundColor: colors.surface1 }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
