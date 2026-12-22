import { Avatar, Icon, Text, size, space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { MediaImage } from './MediaImage';

/** Ancho de cada círculo con su nombre: el de la foto, para que la fila empiece en el margen. */
const BUBBLE_WIDTH = size.avatarLg;

/** Círculo con nombre debajo: fila de historias del feed y destacadas del perfil. */
export function StoryBubble({
  name,
  label,
  photo,
  ring,
  onPress,
}: {
  name: string;
  label: string;
  /** Foto (id de Social) o `'nueva'` para el botón de añadir. */
  photo: string | null | 'nueva';
  ring?: boolean;
  onPress: () => void;
}) {
  let content: ReactNode = null;
  if (photo === 'nueva') {
    content = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="anadir" />
      </View>
    );
  } else if (photo) {
    content = <MediaImage id={photo} poster style={{ flex: 1 }} />;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ alignItems: 'center', gap: space[2], width: BUBBLE_WIDTH }}
    >
      <Avatar name={name} story={ring} photo={content} large />
      <Text variant="bodySm" numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </Pressable>
  );
}
