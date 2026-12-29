import { useTheme } from '@lumen/ui';
import { router, Stack, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { usePillarTracking } from '@/analytics/usePillarTracking';
import { CallBar } from '@/features/calls/CallBar';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
import { useFreshNotices } from '@/center/fresh';
import { useUnreadChats } from '@/messaging/state';
import { useLoadNotificationPrefs } from '@/state/notificationPrefs';
import { useOpenPendingLink } from '@/links/pendingLink';
import { ACCOUNT_LINKS } from './accountLinks';
import { showChrome } from './chrome';
import { ScreenBoundary } from './CrashScreen';
import { haptic } from './haptics';
import { BottomBar } from './BottomBar';
import { splitBar } from './mainBar';
import { isHome, sectionsOf } from './menus';
import { reselect } from './reselect';
import { NoticeBanner } from './NoticeBanner';
import { OrbitMenu } from './OrbitMenu';
import { useRefreshOnReturn } from './useRefreshOnReturn';
import { useNotificationLinks } from './useNotificationLinks';
import { useComeBackReminders } from './useComeBackReminders';
import { useAwayNotices } from './awayNotices';
import { activeLink, PILLAR_BARS } from './pillarBars';
import { SectionBar } from './SectionBar';
import { Sidebar, type NavItem } from './Sidebar';
import { PillarBarContext } from './TopBar';
import { useIsDesktop } from './useLayout';

/** Pantallas de Ajustes con ruta propia: en los menús, la opción marcada sigue siendo Ajustes. */
const UNDER_SETTINGS = ['seguridad', 'privacidad', 'ayuda', 'verificacion'];

const areaOf = (path: string) => path.split('/')[1] || 'inicio';

/**
 * Armazón de la app (TRV-01). En el móvil, la barra con cuatro pestañas y «Más» (`splitBar`) va abajo
 * en Inicio (`BottomBar`) y arriba en las demás portadas (`TopBar`), donde abajo van las secciones del
 * pilar (`SectionBar`). En ordenador, barra lateral con todos los compilados y activos (TRV-18). Las
 * pantallas van en una pila con Inicio al fondo: se entra y se sale con transición y con el gesto de
 * volver, y la anterior conserva dónde estaba.
 */
export function AppShell() {
  const { t } = useTranslation();
  const { colors, reduceMotion, name } = useTheme();
  const desktop = useIsDesktop();
  const pathname = usePathname();
  const active = areaOf(pathname);
  const marked = UNDER_SETTINGS.includes(active) ? 'ajustes' : active;
  const tappedBar = usePillarTracking(active);
  useLoadNotificationPrefs();
  useComeBackReminders();
  useAwayNotices();
  useRefreshOnReturn();
  useOpenPendingLink();
  useNotificationLinks();
  // Al cambiar de pantalla los menús vuelven a estar a la vista.
  useEffect(showChrome, [pathname]);

  const pillars: NavItem[] = [
    { key: 'inicio', label: t('nav.inicio'), icon: 'inicio' },
    ...compiledPillars().map((p) => ({ key: p, label: t(`nav.${p}`), icon: PILLAR_ICONS[p] })),
  ];
  // Cambiar de sección vuelve a ella si ya está abierta debajo; si no, ocupa el sitio de la actual,
  // salvo el de Inicio, que se queda debajo con lo que se estaba leyendo. En el navegador se apila:
  // su «atrás» vuelve a la sección de antes.
  const open = (href: string) => {
    tappedBar();
    haptic.select();
    if (pathname === href) reselect();
    else if (active === 'inicio' || Platform.OS === 'web') router.navigate(href as never);
    else router.dismissTo(href as never);
  };
  const go = (key: string) => open(ACCOUNT_LINKS.find((a) => a.key === key)?.href ?? `/${key}`);
  const [moreOpen, setMoreOpen] = useState(false);
  // En ordenador no hay órbita: al volver a estrechar la ventana no reaparece sola.
  if (desktop && moreOpen) setMoreOpen(false);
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
  // Mensajes tiene pestaña propia en la barra, con su punto de sin leer; el resto de la cuenta y
  // los pilares que no caben salen de «Más».
  const { bar: shown, more } = splitBar([
    ...pillars,
    ...account.filter(({ key }) => key === 'mensajes'),
  ]);
  const orbiting = [...more, ...account.filter((item) => !shown.includes(item))];
  const news = orbiting.some(({ spoken }) => spoken);
  // Una sola barra en toda la app: cuatro pestañas y, en el centro, «Más» con lo demás.
  const barAt = (key: string) => ({
    items: shown.map(({ spoken, ...tab }) => ({ ...tab, news: spoken })),
    active: key,
    onSelect: go,
    label: t('nav.pillars'),
    center: {
      label: t(news ? 'nav.moreNew' : 'nav.more'),
      dot: news,
      onPress: () => setMoreOpen(true),
      active: orbiting.some((item) => item.key === key),
    },
  });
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
    </Stack>
  );

  const pillar = compiledPillars().find((p) => p === active);
  const sections = sectionsOf(pathname);
  const links = (pillar && PILLAR_BARS[pillar]) ?? [];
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
          <PillarBarContext.Provider value={(path) => barAt(areaOf(path))}>
            {screens}
          </PillarBarContext.Provider>
          <NoticeBanner />
        </CallBar>
      </View>
      {isHome(pathname) && !desktop ? <BottomBar {...barAt('inicio')} /> : null}
      {sections && !desktop ? <SectionBar pillar={sections} onOpen={open} /> : null}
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
