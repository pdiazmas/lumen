import { TabBar, orbitaSkin, colors as palette, useTheme } from '@lumen/ui';
import { router, Stack, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePillarTracking } from '@/analytics/usePillarTracking';
import { CallBar } from '@/features/calls/CallBar';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
import { useFreshNotices } from '@/center/fresh';
import { useUnreadChats } from '@/messaging/state';
import { useLoadNotificationPrefs } from '@/state/notificationPrefs';
import { useOpenPendingLink } from '@/links/pendingLink';
import { ACCOUNT_LINKS } from './accountLinks';
import { collapsing, showChrome } from './chrome';
import { ScreenBoundary } from './CrashScreen';
import { DarkTheme } from './DarkTheme';
import { haptic } from './haptics';
import { splitBar } from './mainBar';
import { reselect } from './reselect';
import { NoticeBanner } from './NoticeBanner';
import { OrbitMenu } from './OrbitMenu';
import { useRefreshOnReturn } from './useRefreshOnReturn';
import { useComeBackReminders } from './useComeBackReminders';
import { activeLink, PILLAR_BARS } from './pillarBars';
import { Sidebar, type NavItem } from './Sidebar';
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

/** Pantallas de Ajustes con ruta propia: en los menús, la opción marcada sigue siendo Ajustes. */
const UNDER_SETTINGS = ['seguridad', 'privacidad', 'ayuda', 'verificacion'];

/** Vídeo a pantalla completa con la barra debajo: la barra va en oscuro. */
const ON_MEDIA = /^\/social\/(reels|para-ti)/;

/**
 * Armazón de la app (TRV-01): barra inferior en móvil, con cuatro pilares y «Más» (`splitBar`), y
 * barra lateral en ordenador, con todos los compilados y activos (TRV-18). Las secciones de cada
 * pilar van en pestañas arriba (`SectionPager`). Las pantallas van en una pila con Inicio al fondo:
 * se entra y se sale con transición y con el gesto de volver, y la anterior conserva dónde estaba.
 */
export function AppShell() {
  const { t } = useTranslation();
  const { colors, reduceMotion, name } = useTheme();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const active = pathname.split('/')[1] || 'inicio';
  const marked = UNDER_SETTINGS.includes(active) ? 'ajustes' : active;
  const tappedBar = usePillarTracking(active);
  const [barHeight, setBarHeight] = useState(0);
  useLoadNotificationPrefs();
  useComeBackReminders();
  useRefreshOnReturn();
  useOpenPendingLink();
  // Al cambiar de pantalla los menús vuelven a estar a la vista.
  useEffect(showChrome, [pathname]);

  const pillars: NavItem[] = [
    { key: 'inicio', label: t('nav.inicio'), icon: 'inicio' },
    ...compiledPillars().map((p) => ({ key: p, label: t(`nav.${p}`), icon: PILLAR_ICONS[p] })),
  ];
  // Cambiar de sección vuelve a ella si ya está abierta debajo; si no, ocupa el sitio de la actual,
  // salvo el de Inicio, que se queda debajo con lo que se estaba leyendo.
  const open = (href: string) => {
    tappedBar();
    haptic.select();
    if (pathname === href) reselect();
    else if (active === 'inicio') router.navigate(href as never);
    else router.dismissTo(href as never);
  };
  const go = (key: string) => open(ACCOUNT_LINKS.find((a) => a.key === key)?.href ?? `/${key}`);
  const [moreOpen, setMoreOpen] = useState(false);
  // En ordenador no hay órbita: al volver a estrechar la ventana no reaparece sola.
  if (desktop && moreOpen) setMoreOpen(false);
  const { bar: shown, more } = splitBar(pillars);
  const notices = useFreshNotices((s) => s.unread);
  const chats = useUnreadChats();
  const unseen: Record<string, string | false> = {
    notificaciones: notices > 0 && t('center.unread', { count: notices }),
    mensajes: chats > 0 && t('messages.unreadChats', { count: chats }),
  };
  const account = ACCOUNT_LINKS.map(({ key, icon }) => ({
    key,
    icon,
    label: t(`nav.${key}`),
    spoken: unseen[key] || undefined,
  }));
  const news = account.some(({ spoken }) => spoken);
  const orbiting = [...more, ...account];
  // Una sola barra en toda la app: cuatro pilares y, en el centro, «Más» con el resto y lo de la
  // cuenta.
  const bar = {
    items: shown,
    active: marked,
    onSelect: go,
    label: t('nav.pillars'),
    center: {
      label: t(news ? 'nav.moreNew' : 'nav.more'),
      dot: news,
      onPress: () => setMoreOpen(true),
      active: orbiting.some(({ key }) => key === marked),
    },
  };
  const screens = (
    <Stack
      screenLayout={ScreenBoundary}
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface0 },
        animation: reduceMotion ? 'none' : 'default',
        // La hora y la batería, en claro sobre oscuro y al revés.
        statusBarStyle: name === 'dark' ? 'light' : 'dark',
      }}
    >
      {/* Vídeo a pantalla completa sobre negro: la hora y la batería van en claro. */}
      <Stack.Screen name="social/reels" options={{ statusBarStyle: 'light' }} />
      {/* «Para ti» sube desde abajo, como una hoja que se abre sobre lo que se estaba viendo. */}
      <Stack.Screen
        name="social/para-ti"
        options={{
          animation: reduceMotion ? 'none' : 'slide_from_bottom',
          statusBarStyle: 'light',
        }}
      />
    </Stack>
  );

  const pillar = compiledPillars().find((p) => p === active);
  const links = (pillar && PILLAR_BARS[pillar]) ?? [];
  const barHidden = desktop || IMMERSIVE.some((r) => r.test(pathname));
  // Las pantallas cuelgan siempre del mismo sitio: al girar una tableta o estrechar la ventana
  // cambian los menús, y lo que se estaba escribiendo sigue ahí.
  return (
    <View
      style={{
        flex: 1,
        flexDirection: desktop ? 'row' : 'column',
        backgroundColor: colors.surface0,
      }}
    >
      {desktop ? (
        <Sidebar
          label={t('nav.main')}
          pillars={pillars}
          sections={{
            items: links.map(({ key, icon, href }) => ({
              key: href,
              icon,
              label: t(`nav.bar.${pillar}.${key}`),
            })),
            active: activeLink(links, pathname)?.href,
            onSelect: open,
          }}
          account={account}
          accountTitle={t('nav.account')}
          active={marked}
          onSelect={go}
        />
      ) : null}
      <View style={{ flex: 1 }}>
        <CallBar>
          <View style={{ flex: 1 }}>{screens}</View>
          <NoticeBanner />
        </CallBar>
      </View>
      {barHidden ? null : (
        // La barra se pliega al bajar por una pantalla y vuelve al subir.
        <Animated.View style={barHeight ? collapsing(barHeight) : undefined}>
          <View
            onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
            // Al llegar con el teclado, la barra escondida vuelve a verse.
            onFocus={showChrome}
            style={barHeight ? { position: 'absolute', left: 0, right: 0, top: 0 } : undefined}
          >
            {ON_MEDIA.test(pathname) ? (
              // Bajo un vídeo a pantalla completa la barra va en oscuro, sea cual sea el tema.
              <DarkTheme>
                <View style={{ backgroundColor: palette.dark.surface0 }}>
                  <TabBar {...bar} bottomInset={insets.bottom} />
                </View>
              </DarkTheme>
            ) : (
              // En Social la franja de la barra sigue el fondo de sus pantallas, no el negro de LUMEN.
              <TabBar
                {...bar}
                bottomInset={insets.bottom}
                backdrop={active === 'social' ? orbitaSkin.colors[name].surface0 : undefined}
              />
            )}
          </View>
        </Animated.View>
      )}
      {moreOpen ? (
        <OrbitMenu
          title={t('nav.more')}
          items={orbiting}
          onClose={() => setMoreOpen(false)}
          onSelect={(key) => {
            setMoreOpen(false);
            go(key);
          }}
        />
      ) : null}
    </View>
  );
}
