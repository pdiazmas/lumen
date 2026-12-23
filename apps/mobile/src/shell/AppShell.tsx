import { TabBar, useTheme } from '@lumen/ui';
import { router, Stack, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePillarTracking } from '@/analytics/usePillarTracking';
import { compiledPillars, PILLAR_ICONS, type AppPillar } from '@/pillars/registry';
import { haptic } from './haptics';
import { activeLink, PILLAR_BARS } from './pillarBars';
import { Sidebar, type NavItem } from './Sidebar';
import { SocialTheme } from './SocialTheme';
import { useIsDesktop } from './useLayout';

/** Rutas de la cuenta que solo aparecen en la barra lateral de ordenador. */
const ACCOUNT: { key: string; icon: NavItem['icon']; href: string }[] = [
  { key: 'mensajes', icon: 'chat', href: '/mensajes' },
  { key: 'notificaciones', icon: 'notificacion', href: '/notificaciones' },
  { key: 'buscar', icon: 'buscar', href: '/buscar' },
  { key: 'ajustes', icon: 'ajustes', href: '/ajustes' },
];

/** Pantallas a pantalla completa (chat, llamada, cámara): sin barra de pilares, como en su diseño. */
const IMMERSIVE = [
  /^\/mensajes\/.+/,
  /^\/llamada\//,
  /^\/social\/(camara|crear|publicar|editor-video|historias|nueva-historia)/,
  /^\/citas\/cita-en-curso/,
  // Se abre desde un chat de Citas: sin la barra de Comida.
  /^\/comida\/plan/,
];

/** Vídeo a pantalla completa con la barra debajo: la barra de Social va en negro. */
const ON_MEDIA = /^\/social\/(reels|para-ti)/;

/** La vuelta a Inicio desde la barra de un pilar. */
const HOME_KEY = 'inicio';

/**
 * Armazón de la app (TRV-01): barra inferior en móvil y barra lateral en ordenador. En Inicio la
 * barra lleva los pilares compilados y activos (TRV-18); dentro de un pilar, sus propias secciones
 * y la vuelta a LUMEN. Las pantallas van en una pila: se entra y se sale con transición y con el
 * gesto de volver, y la pantalla anterior conserva dónde estaba.
 */
export function AppShell() {
  const { t } = useTranslation();
  const { colors, reduceMotion } = useTheme();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const active = pathname.split('/')[1] || 'inicio';
  const tappedBar = usePillarTracking(active);

  const pillars: NavItem[] = [
    { key: 'inicio', label: t('nav.inicio'), icon: 'inicio' },
    ...compiledPillars().map((p) => ({ key: p, label: t(`nav.${p}`), icon: PILLAR_ICONS[p] })),
  ];
  // Cambiar de sección vuelve a ella si ya está abierta debajo; si no, ocupa el sitio de la actual.
  const open = (href: string) => {
    tappedBar();
    haptic.select();
    router.dismissTo(href as never);
  };
  const go = (key: string) => open(ACCOUNT.find((a) => a.key === key)?.href ?? `/${key}`);
  const links = PILLAR_BARS[active as AppPillar];
  // Social lleva el diseño de Órbita: su barra son cinco iconos, sin la vuelta a LUMEN (está en la
  // cabecera de su portada).
  const social = active === 'social';
  const bar = links
    ? {
        items: [
          ...(social ? [] : [{ key: HOME_KEY, label: t('nav.lumen'), icon: 'inicio' as const }]),
          ...links.map((link) => ({
            key: link.href,
            label: t(`nav.bar.${active}.${link.key}`),
            icon: link.icon,
          })),
        ],
        active: activeLink(links, pathname)?.href ?? '',
        onSelect: (key: string) => open(key === HOME_KEY ? '/inicio' : key),
        label: t('nav.sections', { pillar: t(`nav.${active}`) }),
      }
    : { items: pillars, active, onSelect: go, label: t('nav.pillars') };
  const screens = (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface0 },
        animation: reduceMotion ? 'none' : 'default',
      }}
    >
      {/* «Para ti» sube desde abajo: se siente como seguir bajando en Inicio, no como otra pantalla. */}
      <Stack.Screen
        name="social/para-ti"
        options={{ animation: reduceMotion ? 'none' : 'slide_from_bottom' }}
      />
    </Stack>
  );

  if (desktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.surface0 }}>
        <Sidebar
          label={t('nav.main')}
          pillars={pillars}
          account={ACCOUNT.map((a) => ({ key: a.key, icon: a.icon, label: t(`nav.${a.key}`) }))}
          accountTitle={t('nav.account')}
          active={active}
          onSelect={go}
        />
        <View style={{ flex: 1 }}>{screens}</View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ flex: 1 }}>{screens}</View>
      {IMMERSIVE.some((r) => r.test(pathname)) ? null : social ? (
        <SocialTheme>
          <TabBar {...bar} bottomInset={insets.bottom} onMedia={ON_MEDIA.test(pathname)} />
        </SocialTheme>
      ) : (
        <TabBar {...bar} bottomInset={insets.bottom} />
      )}
    </View>
  );
}
