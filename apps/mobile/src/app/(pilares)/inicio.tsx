import {
  EmptyState,
  Icon,
  IconButton,
  Text,
  radius,
  size,
  space,
  useTheme,
  type IconName,
} from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useIsDesktop } from '@/shell/useLayout';
import { useSession } from '@/state/session';

function SearchField({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        minHeight: size.touch,
        width: 320,
        paddingHorizontal: space[4],
        borderRadius: radius.full,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name="buscar" size={16} tone="inkSubtle" />
      <Text tone="inkSubtle">{label}</Text>
    </Pressable>
  );
}

/** Accesos de la cabecera. En el móvil Ajustes vive aquí; en ordenador está en la barra lateral. */
const HEADER_LINKS: { icon: IconName; label: string; href: Href }[] = [
  { icon: 'buscar', label: 'nav.buscar', href: '/buscar' },
  { icon: 'chat', label: 'nav.mensajes', href: '/mensajes' },
  { icon: 'notificacion', label: 'nav.notificaciones', href: '/notificaciones' },
  { icon: 'ajustes', label: 'nav.ajustes', href: '/ajustes' },
];

/**
 * Inicio (TRV-01; diseños m-trv-inicio y d-trv-inicio). Vacío hasta que los pilares
 * aporten contenido (el inicio unificado completo es TRV-02, fase 5).
 */
export default function Inicio() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const name = useSession((s) => s.account?.displayName);
  const actions = (
    <>
      {desktop ? (
        <SearchField
          label={t('home.searchPlaceholder')}
          onPress={() => router.navigate('/buscar')}
        />
      ) : null}
      {HEADER_LINKS.filter((l) => !desktop || l.href !== '/ajustes').map((l) => (
        <IconButton
          key={l.label}
          icon={l.icon}
          label={t(l.label)}
          filled={desktop}
          onPress={() => router.navigate(l.href)}
        />
      ))}
    </>
  );
  return (
    <Screen
      header={
        <ScreenHeader
          big
          title={name ? t('home.greeting', { name: name.split(' ')[0] }) : t('home.greetingAnon')}
          actions={actions}
        />
      }
      aside={
        <>
          <Text variant="titleSm">{t('home.today')}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {t('home.todayEmpty')}
          </Text>
        </>
      }
    >
      <View>
        <Text variant="bodySm" tone="inkMuted" style={{ fontFamily: 'Geist_600SemiBold' }}>
          {t('home.forYou')}
        </Text>
        <EmptyState icon="inicio" title={t('home.emptyTitle')} text={t('home.emptyText')} />
      </View>
    </Screen>
  );
}
