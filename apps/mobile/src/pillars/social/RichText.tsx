import { splitRichText } from '@lumen/contracts';
import { Text, fontFamily, onMedia, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import type { StyleProp, TextStyle } from 'react-native';

const STRONG = { fontFamily: fontFamily('sans', '600') };

/** Texto con #etiquetas y @menciones que llevan a su página (SOC-30). */
export function RichText({
  text,
  prefix,
  numberOfLines,
  media,
  onPress,
  style,
}: {
  text: string;
  prefix?: ReactNode;
  numberOfLines?: number;
  /** Va sobre una foto o un vídeo: todo en claro, y los enlaces se distinguen por el grosor. */
  media?: boolean;
  onPress?: () => void;
  style?: StyleProp<TextStyle>;
}) {
  const { skin } = useTheme();
  const link = media ? [onMedia, STRONG] : skin ? { color: skin.link } : undefined;
  return (
    <Text numberOfLines={numberOfLines} onPress={onPress} style={[media && onMedia, style]}>
      {prefix}
      {splitRichText(text).map((segment, i) => {
        if (segment.kind === 'text') return segment.value;
        const isTag = segment.kind === 'hashtag';
        return (
          <Text
            key={i}
            variant={skin ? undefined : 'label'}
            style={link}
            accessibilityRole="link"
            onPress={() =>
              isTag
                ? router.push({
                    pathname: '/social/etiqueta/[tag]',
                    params: { tag: segment.value },
                  })
                : router.push({
                    pathname: '/social/perfil/[usuario]',
                    params: { usuario: segment.value },
                  })
            }
          >
            {isTag ? `#${segment.value}` : `@${segment.value}`}
          </Text>
        );
      })}
    </Text>
  );
}
