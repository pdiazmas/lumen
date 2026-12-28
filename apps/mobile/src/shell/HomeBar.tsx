import { TAB_BAR_HEIGHT, TabBar, space, useTheme } from '@lumen/ui';
import type { ComponentProps } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { collapsing, showChrome } from './chrome';

/**
 * La barra de pilares en Inicio: abajo, porque Inicio no tiene secciones que ocupen ese sitio. Se
 * pliega al bajar por la pantalla y vuelve al subir.
 */
export function HomeBar(bar: Omit<ComponentProps<typeof TabBar>, 'backdrop'>) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  // La barra ya trae debajo su propio aire: el margen del móvil solo pone lo que falte.
  const below = Math.max(bottom - space[2], 0);
  return (
    <Animated.View style={collapsing(space[2] + TAB_BAR_HEIGHT + below)}>
      <View
        // Al llegar con el teclado, la barra escondida vuelve a verse.
        onFocus={showChrome}
        style={{
          paddingTop: space[2],
          paddingBottom: below,
          backgroundColor: colors.surface0,
        }}
      >
        <TabBar {...bar} />
      </View>
    </Animated.View>
  );
}
