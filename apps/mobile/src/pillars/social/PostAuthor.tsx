import {
  Avatar,
  IconButton,
  Text,
  VerifiedBadge,
  fontFamily,
  onMedia,
  space,
  useTheme,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View, type StyleProp, type TextStyle } from 'react-native';
import { ICON_HANG } from '@/shell/Screen';
import { MediaImage } from './MediaImage';
import { openProfile } from './navigation';
import { PersonAvatar } from './PersonAvatar';
import { nameOf } from './profileName';
import type { PostCardState } from './usePostCard';

export const AUTHOR_AVATAR = 34;
const FILL = { width: '100%', height: '100%' } as const;
/** Letra fina de los detalles en Órbita. */
export const REGULAR = { fontFamily: fontFamily('sans', '400') } as const;

/** Lugar de la publicación: lleva a lo publicado allí (SOC-12). */
function PlaceLink({
  place,
  variant,
  style,
}: {
  place: string;
  variant: 'caption' | 'bodySm';
  style?: StyleProp<TextStyle>;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t('social.postsAt', { place })}
      onPress={() => router.push({ pathname: '/social/lugar', params: { nombre: place } })}
      style={{ flexShrink: 1 }}
    >
      <Text variant={variant} tone="inkMuted" numberOfLines={1} style={style}>
        {place}
      </Text>
    </Pressable>
  );
}

/** Autora con su insignia, una línea de detalle y «Más». */
export function PostAuthor({
  card,
  meta,
  location,
  media,
}: {
  card: PostCardState;
  meta: string;
  location?: string | null;
  /** Va sobre una foto o un vídeo a pantalla completa. */
  media?: boolean;
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const over = media ? onMedia : null;
  const { post } = card;
  const name = nameOf(post.author);
  const toProfile = () => openProfile(post.author.username);
  if (skin) {
    const { photo } = post.author;
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingVertical: space[2],
          // El botón de «más» llega casi al borde, como en Órbita (4 px).
          marginRight: media ? 0 : space[1] - space[4],
        }}
      >
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={name}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onPress={toProfile}
        >
          <Avatar
            name={name}
            size={AUTHOR_AVATAR}
            photo={photo ? <MediaImage id={photo} poster style={FILL} /> : null}
          />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={name}
            onPress={toProfile}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[1],
              alignSelf: 'flex-start',
            }}
          >
            <Text variant="label" numberOfLines={1} style={[{ fontSize: 14, flexShrink: 1 }, over]}>
              {post.author.username}
            </Text>
            {post.author.verified ? <VerifiedBadge size={13} label={t('social.verified')} /> : null}
          </Pressable>
          <View style={{ flexDirection: 'row' }}>
            {location ? (
              <PlaceLink place={location} variant="caption" style={[REGULAR, over]} />
            ) : null}
            {meta ? (
              <Text
                variant="caption"
                tone="inkMuted"
                numberOfLines={1}
                style={[REGULAR, { flexShrink: 1 }, over]}
              >
                {location ? ` · ${meta}` : meta}
              </Text>
            ) : null}
          </View>
        </View>
        <IconButton
          icon="mas"
          size={20}
          label={t('social.more')}
          onPress={() => card.setSheet('menu')}
        />
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      {/* La foto también lleva al perfil; para el lector de pantalla basta el enlace del nombre. */}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={name}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={toProfile}
      >
        <PersonAvatar person={post.author} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={name} onPress={toProfile}>
          <Text variant="label">{name}</Text>
        </Pressable>
        <View style={{ flexDirection: 'row' }}>
          {location ? <PlaceLink place={location} variant="bodySm" /> : null}
          <Text variant="bodySm" tone="inkMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {location && meta ? ` · ${meta}` : meta}
          </Text>
        </View>
      </View>
      {/* El dibujo de los tres puntos, y no su zona de toque, llega al margen. */}
      <View style={{ marginRight: -ICON_HANG }}>
        <IconButton icon="mas" label={t('social.more')} onPress={() => card.setSheet('menu')} />
      </View>
    </View>
  );
}
