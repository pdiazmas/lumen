import type { Post } from '@lumen/contracts';
import { Icon, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useScreenMargin } from '@/shell/Screen';
import { MediaImage } from './MediaImage';

const COLUMNS = 3;
const GAP = 2;

/** Cuadrícula de tres columnas: perfil, etiqueta y guardados. */
export function PhotoGrid({ posts }: { posts: Post[] }) {
  const { t } = useTranslation();
  const margin = useScreenMargin();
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
        marginTop: space[2],
        marginHorizontal: -margin,
      }}
    >
      {posts.map((post) => {
        const cover = post.media[0];
        return (
          <Pressable
            key={post.id}
            accessibilityRole="button"
            accessibilityLabel={post.caption || t('social.postTitle')}
            onPress={() =>
              router.push({ pathname: '/social/publicacion/[id]', params: { id: post.id } })
            }
            style={{ width: side, height: side }}
          >
            {cover ? (
              <MediaImage id={cover.id} poster style={{ width: '100%', height: '100%' }} />
            ) : null}
            {post.media.length > 1 || cover?.kind === 'video' ? (
              <View style={{ position: 'absolute', top: space[1], right: space[1] }}>
                <Icon name={cover?.kind === 'video' ? 'reproducir' : 'copiar'} size={18} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
