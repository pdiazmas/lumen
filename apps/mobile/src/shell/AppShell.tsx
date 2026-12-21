import { TabBar, useTheme } from '@lumen/ui';
import { router, Slot, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePillarTracking } from '@/analytics/usePillarTracking';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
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
];

/**
 * Armazón de la app (TRV-01): barra inferior en móvil y barra lateral en ordenador,
 * con Inicio y solo los pilares compilados y activos (TRV-18).
 */
export function AppShell() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const active = pathname.split('/')[1] || 'inicio';
  const tappedBar = usePillarTracking(active);

  const pillars: NavItem[] = [
    { key: 'inicio', label: t('nav.inicio'), icon: 'inicio' },
    ...compiledPillars().map((p) => ({ key: p, label: t(`nav.${p}`), icon: PILLAR_ICONS[p] })),
  ];
  const go = (key: string) => {
    tappedBar();
    const account = ACCOUNT.find((a) => a.key === key);
    router.navigate((account ? account.href : `/${key}`) as never);
  };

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
        <View style={{ flex: 1 }}>
          <Slot />
        </View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
      {IMMERSIVE.some((r) => r.test(pathname)) ? null : (
        <TabBar
          items={pillars}
          active={active}
          onSelect={go}
          label={t('nav.pillars')}
          bottomInset={insets.bottom}
        />
      )}
    </View>
  );
}
