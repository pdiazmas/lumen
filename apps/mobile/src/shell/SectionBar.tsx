import { Dot, Icon, Text, fontFamily, useTheme } from '@lumen/ui';
import { router, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Animated, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnreadDating } from '@/messaging/state';
import type { AppPillar } from '@/pillars/registry';
import { collapsing, showChrome } from './chrome';
import { DarkTheme } from './DarkTheme';
import { haptic } from './haptics';
import { isOnMedia, usePagers } from './menus';
import { PILLAR_BARS, type BarLink } from './pillarBars';
import { SocialTheme } from './SocialTheme';
import { useKeyboardVisible } from './useKeyboardVisible';

const TABS_HEIGHT = 56;
const INDICATOR_INSET = 10;

/** Las pestañas de abajo con el diseño del pilar: Social lleva el suyo, y bajo un vídeo, oscuro. */
export function SectionBar(props: { pillar: AppPillar; onOpen: (href: string) => void }) {
  const media = isOnMedia(usePathname());
  const tabs = <Tabs {...props} />;
  if (props.pillar !== 'social') return tabs;
  return <SocialTheme>{media ? <DarkTheme>{tabs}</DarkTheme> : tabs}</SocialTheme>;
}

/**
 * Las secciones de un pilar (TRV-01), fijas abajo en todas sus pantallas mientras las de encima
 * entran y salen. Con el paginador a la vista, la raya sigue al dedo; en un detalle queda marcada
 * la sección de la que se viene, y tocarla vuelve a ella. Si se llega de fuera, ninguna.
 */
function Tabs({ pillar, onOpen }: { pillar: AppPillar; onOpen: (href: string) => void }) {
  const { t } = useTranslation();
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const pager = usePagers((open) => open[pillar]);
  const dating = useUnreadDating();
  const typing = useKeyboardVisible();
  const links = PILLAR_BARS[pillar] ?? [];
  const inPager = (link: BarLink) => pager?.paged.indexOf(link.href) ?? -1;
  const here = links.find((link) => link.href === pathname);
  // Una sección que se abre aparte (Reels) se marca en su propia pantalla.
  const apart = here && inPager(here) < 0 ? here : undefined;
  const paged = pager && links.find((link) => link.href === pager.paged[pager.index]);
  const active = apart ?? paged;

  const open = (link: BarLink) => {
    const covered = pathname !== pager?.home;
    if (link === active && !covered) return;
    const to = inPager(link);
    if (!pager || to < 0) {
      if (link === apart) return;
      // Lo que se abre aparte va encima, para volver con la flecha a donde se estaba.
      if (pager) {
        haptic.select();
        router.push(link.href as never);
      } else onOpen(link.href);
      return;
    }
    haptic.select();
    if (covered) router.dismissTo(pager.home as never);
    pager.show(to, !covered && !reduceMotion);
  };

  // Android encoge la pantalla con el teclado: las pestañas quedarían encima de él.
  if (typing && Platform.OS === 'android') return null;

  const height = TABS_HEIGHT + insets.bottom;
  const tab = width / links.length;
  const at = (href: string) => links.findIndex((link) => link.href === href) * tab;
  // La raya va de pestaña en pestaña al ritmo del arrastre, saltándose las que se abren aparte.
  const indicator =
    pager && active === paged && pager.paged.length > 1
      ? pager.x.interpolate({
          inputRange: pager.paged.map((_, i) => i * width),
          outputRange: pager.paged.map(at),
          extrapolate: 'clamp',
        })
      : active && at(active.href);
  return (
    // Se pliegan al bajar por la pantalla y vuelven al subir.
    <Animated.View style={collapsing(height)}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel={t('nav.sections', { pillar: t(`nav.${pillar}`) })}
        style={{
          flexDirection: 'row',
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          height,
          paddingBottom: insets.bottom,
          backgroundColor: colors.surface0,
        }}
      >
        {links.map((link) => {
          const on = link === active;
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
                <Icon name={link.icon} size={22} color={on ? colors.ink : colors.inkMuted} />
                {news ? <Dot style={{ top: -2, right: -6 }} /> : null}
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                // Antes de cortar una etiqueta con puntos suspensivos, se encoge un poco.
                adjustsFontSizeToFit
                minimumFontScale={0.8}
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
        {indicator === undefined ? null : (
          <Animated.View
            style={{
              position: 'absolute',
              top: 0,
              left: INDICATOR_INSET,
              width: tab - INDICATOR_INSET * 2,
              height: 2,
              borderRadius: 1,
              backgroundColor: colors.ink,
              transform: [{ translateX: indicator }],
            }}
          />
        )}
      </View>
    </Animated.View>
  );
}
