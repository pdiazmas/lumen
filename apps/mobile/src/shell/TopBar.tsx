import { TAB_BAR_HEIGHT, TabBar, orbitaSkin, useTheme } from '@lumen/ui';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Animated, Platform, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { showChrome, sliding } from './chrome';
import { hasTopBar, isHome, sectionsOf } from './menus';
import { useIsDesktop } from './useLayout';

/** Lo que tarda en irse o volver al abrir y cerrar un detalle: menos que el paso de pantalla. */
const FADE_MS = 160;

const FloatingBarContext = createContext(0);

/** Alto de la barra de pilares que flota sobre esta pantalla y se esconde al bajar; 0 si no la hay. */
export const useFloatingBar = () => useContext(FloatingBarContext);

/** 1 con la barra a la vista y 0 sin ella; `mounted` se queda hasta que acaba de irse. */
function useFade(visible: boolean) {
  const { reduceMotion } = useTheme();
  const opacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: reduceMotion ? 0 : FADE_MS,
      useNativeDriver: Platform.OS !== 'web',
    });
    fade.start(({ finished }) => finished && !visible && setMounted(false));
    return () => fade.stop();
  }, [visible, opacity, reduceMotion]);
  return { opacity, mounted };
}

/**
 * La barra de pilares, arriba y sobre las pantallas: así esconderla no mueve el contenido. La
 * franja de la hora y la batería se queda siempre, para que nada pase por debajo de ellas.
 */
export function TopBar({
  visible,
  social,
  ...bar
}: { visible: boolean; social: boolean } & Omit<ComponentProps<typeof TabBar>, 'backdrop'>) {
  const { colors, name } = useTheme();
  const { top } = useSafeAreaInsets();
  const { opacity, mounted } = useFade(visible);
  if (!mounted) return null;
  // En Social la franja sigue el fondo de sus pantallas, no el negro de LUMEN.
  const backdrop = social ? orbitaSkin.colors[name].surface0 : colors.surface0;
  return (
    <Animated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      // Al llegar con el teclado, la barra escondida vuelve a verse.
      onFocus={showChrome}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1,
        paddingTop: top,
        opacity,
      }}
    >
      <Animated.View style={sliding(TAB_BAR_HEIGHT)}>
        <TabBar {...bar} backdrop={backdrop} />
      </Animated.View>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: top,
          backgroundColor: backdrop,
        }}
      />
    </Animated.View>
  );
}

/**
 * El sitio que los menús dejan a cada pantalla de la pila: la barra de pilares se suma al margen de
 * arriba, y la que haya abajo se queda con el de abajo. Lo decide la ruta de la pantalla y no la que se
 * está viendo, para que la de debajo no dé un salto al abrir encima otra sin barra.
 */
export function BetweenMenus({
  route,
  children,
}: {
  route: { name: string };
  children: ReactNode;
}) {
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const listening = useSystemAccessibility((s) => s.screenReader);
  const path = `/${route.name}`.replace(/\/index$/, '');
  const height = !desktop && hasTopBar(path) ? TAB_BAR_HEIGHT : 0;
  const barBelow = !desktop && (isHome(path) || sectionsOf(path) !== null);
  const inner = useMemo(
    () => ({
      ...insets,
      top: insets.top + height,
      bottom: barBelow ? 0 : insets.bottom,
    }),
    [insets, height, barBelow],
  );
  return (
    <SafeAreaInsetsContext.Provider value={inner}>
      {/* Con lector de pantalla los menús no se esconden: la cabecera va antes que el cuerpo. */}
      <FloatingBarContext.Provider value={listening ? 0 : height}>
        {children}
      </FloatingBarContext.Provider>
    </SafeAreaInsetsContext.Provider>
  );
}
