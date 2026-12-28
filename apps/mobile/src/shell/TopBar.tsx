import { TAB_BAR_HEIGHT, TabBar, orbitaSkin, useTheme } from '@lumen/ui';
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { showChrome, sliding } from './chrome';
import { hasTopBar, isHome, sectionsOf } from './menus';
import { useIsDesktop } from './useLayout';

type PillarBar = Omit<ComponentProps<typeof TabBar>, 'backdrop'>;

/** La barra de pilares con lo abierto en cada ruta: la arma la app y la pinta cada pantalla. */
export const PillarBarContext = createContext<((path: string) => PillarBar) | null>(null);

const FloatingBarContext = createContext(0);

/** Alto de la barra de pilares que flota sobre esta pantalla y se esconde al bajar; 0 si no la hay. */
export const useFloatingBar = () => useContext(FloatingBarContext);

/**
 * La barra de pilares, arriba y sobre su pantalla: así esconderla no mueve el contenido. La franja
 * de la hora y la batería se queda siempre, para que nada pase por debajo de ellas.
 */
function TopBar({ path, bar, floating }: { path: string; bar: PillarBar; floating: boolean }) {
  const { colors, name } = useTheme();
  const { top } = useSafeAreaInsets();
  // En Social la franja sigue el fondo de sus pantallas, no el negro de LUMEN.
  const backdrop = path.startsWith('/social') ? orbitaSkin.colors[name].surface0 : colors.surface0;
  return (
    <View
      pointerEvents="box-none"
      // Al llegar con el teclado, la barra escondida vuelve a verse.
      onFocus={showChrome}
      style={[
        { paddingTop: top },
        floating
          ? { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 }
          : { backgroundColor: backdrop },
      ]}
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
    </View>
  );
}

/**
 * Cada pantalla de la pila entre sus menús: lleva dentro la barra de pilares, si le toca, y deja
 * libre abajo lo que ocupan las secciones. La barra va dentro de la pantalla, y no por encima de
 * todas, para que entre y salga con ella: también al deslizar para volver y a medio camino.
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
  const barFor = useContext(PillarBarContext);
  const path = `/${route.name}`.replace(/\/index$/, '');
  const bar = !desktop && hasTopBar(path) ? barFor?.(path) : undefined;
  // Con lector de pantalla los menús no se esconden: la barra va antes que la pantalla, no encima.
  const floating = !!bar && !listening;
  const above = floating ? TAB_BAR_HEIGHT : 0;
  const barBelow = !desktop && (isHome(path) || sectionsOf(path) !== null);
  const covered = !!bar && listening;
  const inner = useMemo(
    () => ({
      ...insets,
      top: covered ? 0 : insets.top + above,
      bottom: barBelow ? 0 : insets.bottom,
    }),
    [insets, above, covered, barBelow],
  );
  return (
    <View style={{ flex: 1 }}>
      {bar ? <TopBar path={path} bar={bar} floating={floating} /> : null}
      <SafeAreaInsetsContext.Provider value={inner}>
        <FloatingBarContext.Provider value={above}>
          <View style={{ flex: 1 }}>{children}</View>
        </FloatingBarContext.Provider>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}
