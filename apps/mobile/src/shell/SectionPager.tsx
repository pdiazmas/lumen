import { useTheme } from '@lumen/ui';
import { useIsFocused } from 'expo-router';
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentRef,
  type ComponentType,
} from 'react';
import {
  Animated,
  Platform,
  ScrollView,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { AppPillar } from '@/pillars/registry';
import { showChrome } from './chrome';
import { usePagers, type OpenPager } from './menus';
import { PILLAR_BARS } from './pillarBars';
import { useReselect } from './reselect';
import { SectionContext } from './SectionContext';
import { useIsDesktop } from './useLayout';

/** Las pantallas de las secciones de un pilar, por su ruta. Una sección sin pantalla aquí se abre aparte, a pantalla completa (crear, reels). */
export type SectionPages = Record<string, ComponentType>;

interface Options {
  /** Sin deslizar con el dedo: el pilar ya usa ese gesto (las tarjetas de Citas). */
  swipe?: boolean;
}

/** La pantalla de una ruta de sección: el paginador de su pilar, abierto en esa sección. */
export function sectionRoute(pages: SectionPages, href: string, options: Options = {}) {
  function SectionRoute() {
    return <SectionPager pages={pages} initial={href} {...options} />;
  }
  SectionRoute.displayName = `Section(${href})`;
  return SectionRoute;
}

/** En ordenador, la sección pedida es la única página. */
const ONLY_SECTION = { active: true, entry: true };

/**
 * Las secciones de un pilar como páginas que se deslizan de lado (TRV-01): se pasa de una a otra
 * arrastrando o tocando su pestaña, abajo (`SectionBar`), y el resalte sigue al dedo. Las páginas se
 * montan al abrirse o al empezar a arrastrar, y conservan su estado.
 */
export function SectionPager({
  pages,
  initial,
  swipe = true,
}: {
  pages: SectionPages;
  initial: string;
  swipe?: boolean;
}) {
  const { colors, reduceMotion } = useTheme();
  const desktop = useIsDesktop();
  const { width } = useWindowDimensions();
  const pillar = initial.split('/')[1] as AppPillar;
  const links = PILLAR_BARS[pillar] ?? [];
  const paged = links.filter((link) => pages[link.href]);
  const start = Math.max(
    0,
    paged.findIndex((link) => link.href === initial),
  );
  const [index, setIndex] = useState(start);
  const [mounted, setMounted] = useState(() => new Set([start]));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const x = useRef(new Animated.Value(start * width)).current;

  const enter = (to: number) => {
    setMounted((seen) => (seen.has(to) ? seen : new Set(seen).add(to)));
    setIndex(to);
  };
  const show = (to: number, animated = !reduceMotion) => {
    enter(to);
    showChrome();
    scroll.current?.scrollTo({ x: to * width, animated });
  };
  // Tocar el pilar en la barra estando en otra de sus pestañas lleva a su portada, la primera. En
  // ordenador se toca la sección en la barra lateral: es la de la ruta.
  useReselect(() => show(desktop ? start : 0));
  // Al girar o cambiar el ancho, las páginas ya miden lo nuevo: se vuelve a colocar la que se veía.
  const place = () => scroll.current?.scrollTo({ x: index * width, animated: false });
  const resized = useEffectEvent(place);
  useEffect(() => resized(), [width]);
  // En la web, taparla con otra pantalla mueve el resalte a la primera pestaña.
  // Solo al volver: al cambiar de pestaña lo lleva el desplazamiento.
  const focused = useIsFocused();
  const align = useEffectEvent(() => x.setValue(index * width));
  useEffect(() => {
    if (focused) align();
  }, [focused, width]);

  // Las pestañas de abajo siguen a este paginador mientras esté abierto, también bajo un detalle.
  const move = useEffectEvent(show);
  const hrefs = paged.map((link) => link.href).join();
  useEffect(() => {
    const open: OpenPager = {
      home: initial,
      paged: hrefs.split(','),
      index,
      x,
      show: (to, animated) => move(to, animated),
    };
    usePagers.setState({ [pillar]: open });
  }, [pillar, initial, hrefs, index, x]);
  useEffect(
    () => () => {
      if (usePagers.getState()[pillar]?.x === x) usePagers.setState({ [pillar]: undefined });
    },
    [pillar, x],
  );

  const Current = pages[paged[index]?.href ?? initial];
  if (!Current) return null;
  // En ordenador las secciones están en la barra lateral: solo la pedida o, si se ha ensanchado la
  // ventana, la que se estaba viendo.
  if (desktop)
    return (
      <SectionContext.Provider value={ONLY_SECTION}>
        <Current />
      </SectionContext.Provider>
    );
  if (paged.length < 2) return <Current />;

  const mountAll = () =>
    setMounted((seen) => (seen.size === paged.length ? seen : new Set(paged.map((_, i) => i))));
  const settled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    showChrome();
    // Con el gesto de tres dedos de VoiceOver se llega sin arrastrar: la página aún no está montada.
    enter(Math.round(event.nativeEvent.contentOffset.x / width));
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <Animated.ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        scrollEnabled={swipe}
        bounces={false}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentOffset={{ x: start * width, y: 0 }}
        // Donde `contentOffset` no se aplica al montar (web, Android), se coloca al medirse.
        onLayout={place}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
          useNativeDriver: true,
        })}
        onScrollBeginDrag={mountAll}
        onMomentumScrollEnd={settled}
        style={{ flex: 1 }}
      >
        {paged.map((link, i) => {
          const Page = pages[link.href]!;
          return (
            <View
              key={link.href}
              style={{ width, height: '100%' }}
              // La página que no se ve no existe para el lector de pantalla.
              accessibilityElementsHidden={i !== index}
              importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}
              // Con teclado, en la web, tampoco se entra en ella.
              {...(Platform.OS === 'web' ? { inert: i !== index } : null)}
            >
              {mounted.has(i) ? (
                <SectionContext.Provider value={{ active: i === index, entry: i === start }}>
                  <Page />
                </SectionContext.Provider>
              ) : null}
            </View>
          );
        })}
      </Animated.ScrollView>
    </View>
  );
}
