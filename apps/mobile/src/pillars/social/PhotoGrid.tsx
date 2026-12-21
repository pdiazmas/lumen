import type { Post } from '@lumen/contracts';
import { space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { MediaImage } from './MediaImage';

const COLUMNS = 3;
const GAP = 2;

/** Cuadrícula de tres columnas: perfil, etiqueta y guardados. */
export function PhotoGrid({ posts }: { posts: Post[] }) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const side = width ? (width - GAP * (COLUMNS - 1)) / COLUMNS : 0;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginTop: space[2] }}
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
          </Pressable>
        );
      })}
    </View>
  );
}
