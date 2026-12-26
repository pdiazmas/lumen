import { Avatar, Icon, Text, size, space, useTheme, type AvatarRing, fontFamily } from '@lumen/ui';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { MediaImage } from './MediaImage';

/** Ancho de cada círculo con su nombre: el de la foto, para que la fila empiece en el margen. */
const BUBBLE_WIDTH = size.avatarLg;

/** Medidas de la fila de historias de Órbita (Social). */
const SKIN = { width: 68, avatar: 66, badge: 24 } as const;

/** Lado de la insignia «+» de «Tu historia» sin piel. */
const ADD_BADGE = 22;

/** Círculo con nombre debajo: fila de historias del feed y destacadas del perfil. */
export function StoryBubble({
  name,
  label,
  spoken = label,
  photo,
  ring,
  state,
  add,
  onPress,
}: {
  name: string;
  label: string;
  /** Lo que se oye, si el nombre de debajo no basta: que es una historia y si ya se ha visto. */
  spoken?: string;
  /** Foto (id de Social) o `'nueva'` para el botón de añadir. */
  photo: string | null | 'nueva';
  ring?: boolean;
  /** Estado del anillo en Social: sin ver, vista o de mejores amigos. */
  state?: AvatarRing;
  /** «Tu historia» sin historia: la cara con el botón de añadir en la esquina. */
  add?: boolean;
  onPress: () => void;
}) {
  const { colors, skin } = useTheme();
  let content: ReactNode = null;
  if (photo === 'nueva') {
    content = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="anadir" />
      </View>
    );
  } else if (photo) {
    content = <MediaImage id={photo} poster style={{ width: '100%', height: '100%' }} />;
  }
  if (skin) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken}
        onPress={onPress}
        style={{ alignItems: 'center', gap: 6, width: SKIN.width }}
      >
        <View>
          <Avatar
            name={name}
            size={SKIN.avatar}
            ring={ring ? (state ?? 'unseen') : null}
            photo={content}
          />
          {add ? (
            <View
              style={{
                position: 'absolute',
                right: -2,
                bottom: -2,
                width: SKIN.badge,
                height: SKIN.badge,
                borderRadius: SKIN.badge / 2,
                backgroundColor: skin.primary,
                borderWidth: 2,
                borderColor: colors.surface0,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="anadir" size={14} strokeWidth={2.6} tone="brandInk" />
            </View>
          ) : null}
        </View>
        <Text
          variant="caption"
          tone={add ? 'inkMuted' : 'ink'}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={{ fontFamily: fontFamily('sans', '400'), maxWidth: SKIN.width }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={onPress}
      style={{ alignItems: 'center', gap: space[2], width: BUBBLE_WIDTH }}
    >
      <View>
        <Avatar name={name} ring={ring ? (state ?? 'unseen') : null} photo={content} large />
        {add ? (
          // Igual que en Social: la cara de la persona con el «+» en la esquina.
          <View
            style={{
              position: 'absolute',
              right: -2,
              bottom: -2,
              width: ADD_BADGE,
              height: ADD_BADGE,
              borderRadius: ADD_BADGE / 2,
              backgroundColor: colors.ink,
              borderWidth: 2,
              borderColor: colors.surface0,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="anadir" size={14} color={colors.surface0} />
          </View>
        ) : null}
      </View>
      <Text variant="bodySm" numberOfLines={2} align="center" maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </Pressable>
  );
}
