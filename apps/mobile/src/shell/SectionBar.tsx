import { useTheme } from '@lumen/ui';
import { router, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Platform, useWindowDimensions } from 'react-native';
import { useUnreadDating } from '@/messaging/state';
import type { AppPillar } from '@/pillars/registry';
import { BottomBar } from './BottomBar';
import { DarkTheme } from './DarkTheme';
import { haptic } from './haptics';
import { isOnMedia, usePagers } from './menus';
import { PILLAR_BARS, type BarLink } from './pillarBars';
import { SocialTheme } from './SocialTheme';
import { useKeyboardVisible } from './useKeyboardVisible';

/** Las pestañas de abajo con el diseño del pilar: Social lleva el suyo, y bajo un vídeo, oscuro. */
export function SectionBar(props: { pillar: AppPillar; onOpen: (href: string) => void }) {
  const media = isOnMedia(usePathname());
  const tabs = <Tabs {...props} />;
  if (props.pillar !== 'social') return tabs;
  return <SocialTheme>{media ? <DarkTheme>{tabs}</DarkTheme> : tabs}</SocialTheme>;
}

/**
 * Las secciones de un pilar (TRV-01), fijas abajo en todas sus pantallas mientras las de encima
 * entran y salen. Con el paginador a la vista, el resalte sigue al dedo; en un detalle queda marcada
 * la sección de la que se viene, y tocarla vuelve a ella. Si se llega de fuera, ninguna.
 */
function Tabs({ pillar, onOpen }: { pillar: AppPillar; onOpen: (href: string) => void }) {
  const { t } = useTranslation();
  const { reduceMotion } = useTheme();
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

  const at = (href: string) => links.findIndex((link) => link.href === href);
  // El resalte va de pestaña en pestaña al ritmo del arrastre, saltándose las que se abren aparte.
  const highlight =
    pager && active === paged && pager.paged.length > 1
      ? pager.x.interpolate({
          inputRange: pager.paged.map((_, i) => i * width),
          outputRange: pager.paged.map(at),
          extrapolate: 'clamp',
        })
      : undefined;
  return (
    <BottomBar
      label={t('nav.sections', { pillar: t(`nav.${pillar}`) })}
      items={links.map(({ key, icon, href }) => {
        const label = t(`nav.bar.${pillar}.${key}`);
        // Los mensajes de Citas no se asoman fuera de Citas: aquí es donde se señalan.
        const news = href === '/citas/matches' && dating > 0;
        return { key, icon, label, news: news ? t('nav.withNews', { name: label }) : undefined };
      })}
      active={active?.key}
      highlight={highlight}
      onSelect={(key) => open(links.find((link) => link.key === key)!)}
      testID="section"
    />
  );
}
