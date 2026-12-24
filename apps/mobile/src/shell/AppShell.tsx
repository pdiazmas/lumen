import { ListItem, Sheet, TabBar, orbitaSkin, colors as palette, useTheme } from '@lumen/ui';
import { router, Stack, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePillarTracking } from '@/analytics/usePillarTracking';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
import { collapsing, showChrome } from './chrome';
import { DarkTheme } from './DarkTheme';
import { haptic } from './haptics';
import { splitBar } from './mainBar';
import { NoticeBanner } from './NoticeBanner';
import { useComeBackReminders } from './useComeBackReminders';
import { Sidebar, type NavItem } from './Sidebar';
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

/** Vídeo a pantalla completa con la barra debajo: la barra va en oscuro. */
const ON_MEDIA = /^\/social\/(reels|para-ti)/;

/**
 * Armazón de la app (TRV-01): barra inferior en móvil y barra lateral en ordenador. La barra
 * lleva siempre los pilares compilados y activos (TRV-18), para saltar de uno a otro desde
 * cualquier pantalla; las secciones de cada pilar van en pestañas bajo su cabecera. Las pantallas van en una pila: se entra y se sale con transición y con el
 * gesto de volver, y la pantalla anterior conserva dónde estaba.
 */
export function AppShell() {
  const { t } = useTranslation();
  const { colors, reduceMotion, name } = useTheme();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const active = pathname.split('/')[1] || 'inicio';
  const tappedBar = usePillarTracking(active);
  const [barHeight, setBarHeight] = useState(0);
  useComeBackReminders();
  // Al cambiar de pantalla los menús vuelven a estar a la vista.
  useEffect(showChrome, [pathname]);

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
  // El último pilar abierto desde «Más» se queda en el cuarto hueco de la barra.
  const [recent, setRecent] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Entrar en un pilar que estaba en «Más» lo sube a la barra en ese mismo pintado.
  const hidden = splitBar(pillars, recent).more.some((p) => p.key === active);
  if (hidden) setRecent(active);
  const { bar: shown, more } = splitBar(pillars, hidden ? active : recent);
  // Una sola barra en toda la app: cuatro pilares y, en el centro, «Más» con el resto y lo de la
  // cuenta. Las secciones de cada pilar van arriba, en sus portadas (`SectionTabs`).
  const bar = {
    items: shown,
    active,
    onSelect: go,
    label: t('nav.pillars'),
    center: { label: t('nav.more'), onPress: () => setMoreOpen(true) },
  };
  const account = ACCOUNT.map((a) => ({ key: a.key, icon: a.icon, label: t(`nav.${a.key}`) }));
  const screens = (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface0 },
        animation: reduceMotion ? 'none' : 'default',
        // La hora y la batería, en claro sobre oscuro y al revés.
        statusBarStyle: name === 'dark' ? 'light' : 'dark',
      }}
    >
      {/* «Para ti» sube desde abajo: se siente como seguir bajando en Inicio, no como otra pantalla. */}
      {/* Vídeo a pantalla completa sobre negro: la hora y la batería van en claro. */}
      <Stack.Screen name="social/reels" options={{ statusBarStyle: 'light' }} />
      <Stack.Screen
        name="social/para-ti"
        options={{
          animation: reduceMotion ? 'none' : 'slide_from_bottom',
          statusBarStyle: 'light',
        }}
      />
    </Stack>
  );

  if (desktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.surface0 }}>
        <Sidebar
          label={t('nav.main')}
          pillars={pillars}
          account={account}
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
      <NoticeBanner />
      {IMMERSIVE.some((r) => r.test(pathname)) ? null : (
        // La barra se pliega al bajar por una pantalla y vuelve al subir.
        <Animated.View style={barHeight ? collapsing(barHeight) : undefined}>
          <View
            onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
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
        <Sheet visible title={t('nav.more')} onClose={() => setMoreOpen(false)}>
          {[...more, ...account].map((item, i, all) => (
            <ListItem
              key={item.key}
              icon={item.icon}
              title={item.label}
              last={i === all.length - 1}
              onPress={() => {
                setMoreOpen(false);
                go(item.key);
              }}
            />
          ))}
        </Sheet>
      ) : null}
    </View>
  );
}
