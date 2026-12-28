import { TAB_BAR_HEIGHT, TabBar, colors as palette, orbitaSkin, useTheme } from '@lumen/ui';
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { showChrome, sliding } from './chrome';
import { DarkTheme } from './DarkTheme';
import { useIsDesktop } from './useLayout';

/** Pantallas a pantalla completa (chat, llamada, cámara): sin barra de pilares, como en su diseño. */
const IMMERSIVE = [
  /^\/mensajes\/.+/,
  /^\/llamada\//,
  /^\/social\/(camara|crear|publicar|editor-video|historias|nueva-historia)/,
  /^\/citas\/cita-en-curso/,
  // Se abre desde un chat de Citas: sin la barra de Comida.
  /^\/comida\/plan/,
];

/** Vídeo a pantalla completa bajo la barra: la barra va en oscuro. */
const ON_MEDIA = /^\/social\/reels/;

export const isImmersive = (path: string) => IMMERSIVE.some((r) => r.test(path));
export const isOnMedia = (path: string) => ON_MEDIA.test(path);

const FloatingBarContext = createContext(0);

/** Alto de la barra de pilares que flota sobre esta pantalla y se esconde al bajar; 0 si no la hay. */
export const useFloatingBar = () => useContext(FloatingBarContext);

/**
 * La barra de pilares, arriba y sobre las pantallas: así esconderla no mueve el contenido. La
 * franja de la hora y la batería se queda siempre, para que nada pase por debajo de ellas.
 */
export function TopBar({
  media,
  social,
  ...bar
}: { media: boolean; social: boolean } & Omit<ComponentProps<typeof TabBar>, 'backdrop'>) {
  const { colors, name } = useTheme();
  const { top } = useSafeAreaInsets();
  // En Social la franja sigue el fondo de sus pantallas, no el negro de LUMEN.
  const lumen = social ? orbitaSkin.colors[name].surface0 : colors.surface0;
  const backdrop = media ? palette.dark.surface0 : lumen;
  const tabs = <TabBar {...bar} backdrop={backdrop} />;
  return (
    <View
      pointerEvents="box-none"
      // Al llegar con el teclado, la barra escondida vuelve a verse.
      onFocus={showChrome}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, paddingTop: top }}
    >
      <Animated.View style={sliding(TAB_BAR_HEIGHT)}>
        {media ? <DarkTheme>{tabs}</DarkTheme> : tabs}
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
 * El sitio que la barra de pilares deja a cada pantalla de la pila: se suma al margen de arriba. Lo
 * decide la ruta de la pantalla y no la que se está viendo, para que la de debajo no dé un salto al
 * abrir encima otra sin barra.
 */
export function UnderTopBar({ route, children }: { route: { name: string }; children: ReactNode }) {
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const listening = useSystemAccessibility((s) => s.screenReader);
  const path = `/${route.name}`.replace(/\/index$/, '');
  const height = desktop || isImmersive(path) ? 0 : TAB_BAR_HEIGHT;
  const top = insets.top + height;
  // Un vídeo empieza debajo de la barra: detrás quedaría tapado.
  const pushed = isOnMedia(path) ? top : 0;
  const inner = useMemo(() => ({ ...insets, top: top - pushed }), [insets, top, pushed]);
  return (
    <SafeAreaInsetsContext.Provider value={inner}>
      {/* Con lector de pantalla los menús no se esconden: la cabecera va antes que el cuerpo. */}
      <FloatingBarContext.Provider value={listening ? 0 : height}>
        <View style={{ flex: 1, paddingTop: pushed }}>{children}</View>
      </FloatingBarContext.Provider>
    </SafeAreaInsetsContext.Provider>
  );
}
