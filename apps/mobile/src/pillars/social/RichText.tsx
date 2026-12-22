import { splitRichText } from '@lumen/contracts';
import { Text } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import type { StyleProp, TextStyle } from 'react-native';

/** Texto con #etiquetas y @menciones que llevan a su página (SOC-30). */
export function RichText({
  text,
  prefix,
  numberOfLines,
  style,
}: {
  text: string;
  prefix?: ReactNode;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text numberOfLines={numberOfLines} style={style}>
      {prefix}
      {splitRichText(text).map((segment, i) => {
        if (segment.kind === 'text') return segment.value;
        const isTag = segment.kind === 'hashtag';
        return (
          <Text
            key={i}
            variant="label"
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
