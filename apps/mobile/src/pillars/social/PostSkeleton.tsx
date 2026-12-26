import { radius, space, useTheme } from '@lumen/ui';
import { View } from 'react-native';
import { useScreenMargin } from '@/shell/Screen';
import { useIsDesktop } from '@/shell/useLayout';
import { AUTHOR_AVATAR } from './PostAuthor';

/** Hueco con la forma de una publicación mientras carga el feed: la pantalla no salta al llegar. */
export function PostSkeleton() {
  const { colors } = useTheme();
  const margin = useScreenMargin();
  const desktop = useIsDesktop();
  const block = { backgroundColor: colors.surface1, borderRadius: radius.md };
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ gap: space[1] }}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: space[2] }}
      >
        <View
          style={[
            block,
            { width: AUTHOR_AVATAR, height: AUTHOR_AVATAR, borderRadius: radius.full },
          ]}
        />
        <View style={[block, { width: '40%', height: space[3] }]} />
      </View>
      <View
        style={[
          { aspectRatio: 1, backgroundColor: colors.surface1 },
          desktop ? { borderRadius: radius.lg } : { marginHorizontal: -margin },
        ]}
      />
      <View style={[block, { width: '70%', height: space[3], marginTop: space[3] }]} />
    </View>
  );
}
