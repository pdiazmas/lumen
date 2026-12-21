import {
  Button,
  Icon,
  IconButton,
  ListItem,
  Text,
  radius,
  SecurityAlert,
  size,
  space,
  useTheme,
  type IconName,
} from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { centerApi } from '@/center/api';
import { homeItemText, TOPIC_ICONS } from '@/center/text';
import { pillarList, VERIFIED_PILLARS } from '@/pillars/names';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
import { ListSection } from '@/shell/ListSection';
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
 * Sin nada destacado todavía: accesos a los pilares de esta versión y, si falta, la verificación
 * que piden algunos de ellos.
 */
function GettingStarted() {
  const { t } = useTranslation();
  // Solo se invita a verificar a quien no lo ha intentado o tiene que repetir.
  const canStart = useSession((s) =>
    ['none', 'rejected'].includes(s.account?.verification ?? 'approved'),
  );
  const pillars = compiledPillars();
  const needsKyc = VERIFIED_PILLARS.filter((p) => pillars.includes(p));
  return (
    <>
      <Text tone="inkMuted">{t('home.emptyText')}</Text>
      <ListSection title={t('home.start')}>
        <View>
          {pillars.map((p, i) => (
            <ListItem
              key={p}
              icon={PILLAR_ICONS[p]}
              title={t(`nav.${p}`)}
              subtitle={t(`onboarding.${p}`)}
              chevron
              last={i === pillars.length - 1}
              onPress={() => router.navigate(`/${p}` as Href)}
            />
          ))}
        </View>
      </ListSection>
      {canStart && needsKyc.length ? (
        <SecurityAlert
          tone="info"
          icon="verificado"
          title={t('kyc.title')}
          text={t('kyc.intro', { pillars: pillarList(t, needsKyc) })}
          actions={
            <Button
              label={t('kyc.start')}
              variant="solid"
              small
              onPress={() => router.push('/verificacion')}
            />
          }
        />
      ) : null}
    </>
  );
}

/**
 * Inicio unificado (TRV-01, TRV-02; diseños m-trv-inicio y d-trv-inicio): lo destacado de cada
 * pilar encendido y un punto en la campana si hay avisos sin ver.
 */
export default function Inicio() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const name = useSession((s) => s.account?.displayName);
  const { data } = useFocusedResource(centerApi.home);
  const unread = data?.unread ?? 0;
  const items = data?.items ?? [];
  const actions = (
    <>
      {desktop ? (
        <SearchField
          label={t('home.searchPlaceholder')}
          onPress={() => router.navigate('/buscar')}
        />
      ) : null}
      {HEADER_LINKS.filter((l) => !desktop || l.href !== '/ajustes').map((l) => {
        const notices = l.href === '/notificaciones' && unread > 0;
        return (
          <IconButton
            key={l.label}
            icon={l.icon}
            label={notices ? t('center.unread', { count: unread }) : t(l.label)}
            filled={desktop}
            dot={notices}
            onPress={() => router.navigate(l.href)}
          />
        );
      })}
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
      {items.length ? (
        <ListSection title={t('home.forYou')}>
          <View>
            {items.map((item, i) => {
              const { title, subtitle, href } = homeItemText(item, t);
              return (
                <ListItem
                  key={item.kind}
                  icon={TOPIC_ICONS[item.topic]}
                  title={title}
                  subtitle={subtitle}
                  chevron
                  last={i === items.length - 1}
                  onPress={() => router.push(href)}
                />
              );
            })}
          </View>
        </ListSection>
      ) : (
        <GettingStarted />
      )}
    </Screen>
  );
}
