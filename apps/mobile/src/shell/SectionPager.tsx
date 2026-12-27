import { Dot, Icon, Text, fontFamily, useTheme } from '@lumen/ui';
import { router, useFocusEffect } from 'expo-router';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentRef,
  type ComponentType,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppPillar } from '@/pillars/registry';
import { showChrome, sliding } from './chrome';
import { haptic } from './haptics';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { useUnreadDating } from '@/messaging/state';
import { PILLAR_BARS, type BarLink } from './pillarBars';
import { useReselect } from './reselect';
import { SectionContext } from './SectionContext';
import { useIsDesktop } from './useLayout';

const TABS_HEIGHT = 52;
const INDICATOR_INSET = 10;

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
const ONLY_SECTION = { active: true, entry: true, inset: null };

/**
 * Las secciones de un pilar como páginas que se deslizan de lado, con sus pestañas fijas arriba
 * (TRV-01): se pasa de una a otra arrastrando o tocando la pestaña, y la raya sigue al dedo. Las
 * páginas se montan al abrirse o al empezar a arrastrar, y conservan su estado.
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
  const { t } = useTranslation();
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  const { width } = useWindowDimensions();
  const floating = !useSystemAccessibility((s) => s.screenReader);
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
  const show = (to: number) => {
    enter(to);
    showChrome();
    scroll.current?.scrollTo({ x: to * width, animated: !reduceMotion });
  };
  // Tocar el pilar en la barra estando en otra de sus pestañas lleva a su portada, la primera. En
  // ordenador se toca la sección en la barra lateral: es la de la ruta.
  useReselect(() => show(desktop ? start : 0));
  // Al girar o cambiar el ancho, las páginas ya miden lo nuevo: se vuelve a colocar la que se veía.
  const place = () => scroll.current?.scrollTo({ x: index * width, animated: false });
  const resized = useEffectEvent(place);
  useEffect(() => resized(), [width]);
  // En la web, taparla con otra pantalla mueve la raya a la primera pestaña.
  useFocusEffect(useCallback(() => x.setValue(index * width), [x, index, width]));

  const dating = useUnreadDating();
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
  const open = (link: BarLink) => {
    const to = paged.indexOf(link);
    if (to === index) return;
    haptic.select();
    if (to < 0) router.push(link.href as never);
    else show(to);
  };
  const settled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    showChrome();
    // Con el gesto de tres dedos de VoiceOver se llega sin arrastrar: la página aún no está montada.
    enter(Math.round(event.nativeEvent.contentOffset.x / width));
  };

  const tab = width / links.length;
  // La raya va de pestaña en pestaña al ritmo del arrastre, saltándose las que se abren aparte.
  const indicator =
    paged.length > 1
      ? x.interpolate({
          inputRange: paged.map((_, i) => i * width),
          outputRange: paged.map((link) => links.indexOf(link) * tab),
          extrapolate: 'clamp',
        })
      : 0;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0, paddingTop: insets.top }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <Animated.View
          accessibilityRole="tablist"
          accessibilityLabel={t('nav.sections', { pillar: t(`nav.${pillar}`) })}
          style={{
            flexDirection: 'row',
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border,
            height: TABS_HEIGHT,
            backgroundColor: colors.surface0,
            // Las pestañas van sobre la página: se esconden al bajar por ella y vuelven al subir. Con
            // lector de pantalla no se esconden y van antes, para que las lea primero.
            ...(floating
              ? {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  zIndex: 2,
                  ...sliding(TABS_HEIGHT),
                }
              : null),
          }}
        >
          {links.map((link) => {
            const on = paged[index] === link;
            const name = t(`nav.bar.${pillar}.${link.key}`);
            // Los mensajes de Citas no se asoman fuera de Citas: aquí es donde se señalan.
            const news = link.href === '/citas/matches' && dating > 0;
            const label = news ? t('nav.withNews', { name }) : name;
            return (
              <Pressable
                key={link.href}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected: on }}
                aria-selected={on}
                testID={`section-${link.key}`}
                accessibilityShowsLargeContentViewer
                accessibilityLargeContentTitle={label}
                // Al llegar con el teclado, las pestañas escondidas vuelven a verse.
                onFocus={showChrome}
                onPress={() => open(link)}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
              >
                <View>
                  <Icon name={link.icon} size={20} color={on ? colors.ink : colors.inkMuted} />
                  {news ? <Dot style={{ top: -2, right: -6 }} /> : null}
                </View>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={{
                    fontSize: 11.5,
                    lineHeight: 14,
                    fontFamily: fontFamily('sans', on ? '700' : '500'),
                    color: on ? colors.ink : colors.inkMuted,
                  }}
                >
                  {name}
                </Text>
              </Pressable>
            );
          })}
          <Animated.View
            style={{
              position: 'absolute',
              bottom: 0,
              left: INDICATOR_INSET,
              width: tab - INDICATOR_INSET * 2,
              height: 2,
              borderRadius: 1,
              backgroundColor: colors.ink,
              transform: [{ translateX: indicator }],
            }}
          />
        </Animated.View>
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
                  <SectionContext.Provider
                    value={{
                      active: i === index,
                      entry: i === start,
                      inset: floating ? TABS_HEIGHT : 0,
                    }}
                  >
                    <Page />
                  </SectionContext.Provider>
                ) : null}
              </View>
            );
          })}
        </Animated.ScrollView>
      </View>
    </View>
  );
}
