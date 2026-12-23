import { radius, size, space, useTheme } from '@lumen/ui';
import { View } from 'react-native';

/** Hueco con la forma de una publicación mientras carga el feed: la pantalla no salta al llegar. */
export function PostSkeleton() {
  const { colors } = useTheme();
  const block = { backgroundColor: colors.surface1, borderRadius: radius.md };
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ gap: space[3] }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <View
          style={[
            block,
            { width: size.avatarSm, height: size.avatarSm, borderRadius: radius.full },
          ]}
        />
        <View style={[block, { width: '40%', height: space[3] }]} />
      </View>
      <View style={[block, { aspectRatio: 1 }]} />
      <View style={[block, { width: '70%', height: space[3] }]} />
    </View>
  );
}
