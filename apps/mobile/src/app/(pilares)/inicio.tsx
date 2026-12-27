import {
  Button,
  Icon,
  IconButton,
  ListItem,
  Logo,
  Text,
  radius,
  SecurityAlert,
  size,
  space,
  useTheme,
  type IconName,
} from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { Fragment, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { refreshVisible } from '@/api/visible';
import { centerApi } from '@/center/api';
import { noticesUnread, useFreshNotices, useFreshResource } from '@/center/fresh';
import { HomeCard } from '@/center/HomeCard';
import BancoHomeSummary from '@/pillars/banco/HomeSummary';
import ComidaHomeSummary from '@/pillars/comida/HomeSummary';
import TiendaHomeSummary from '@/pillars/tienda/HomeSummary';
import TrabajoHomeSummary from '@/pillars/trabajo/HomeSummary';
import { pillarList, VERIFIED_PILLARS } from '@/pillars/names';
import { compiledPillars, isCompiled, PILLAR_ICONS } from '@/pillars/registry';
import SocialHomeFeed from '@/pillars/social/HomeFeed';
import { Boundary } from '@/shell/CrashScreen';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { useIsDesktop } from '@/shell/useLayout';
import { useToday } from '@/shell/useToday';
import { useUnreadChats } from '@/messaging/state';
import { useSession } from '@/state/session';

const LOGO_HEIGHT = 24;

/** Las tarjetas propias de cada pilar, en el orden en que salen. */
const PILLAR_SUMMARIES = [
  { pillar: 'banco', Summary: BancoHomeSummary },
  { pillar: 'comida', Summary: ComidaHomeSummary },
  { pillar: 'tienda', Summary: TiendaHomeSummary },
  { pillar: 'trabajo', Summary: TrabajoHomeSummary },
] as const;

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

/** Accesos de la cabecera. En ordenador, buscar tiene su campo y Ajustes está en la barra lateral. */
const HEADER_LINKS: { icon: IconName; label: string; href: Href; phoneOnly?: boolean }[] = [
  { icon: 'buscar', label: 'nav.buscar', href: '/buscar', phoneOnly: true },
  { icon: 'chat', label: 'nav.mensajes', href: '/mensajes' },
  { icon: 'notificacion', label: 'nav.notificaciones', href: '/notificaciones' },
  { icon: 'ajustes', label: 'nav.ajustes', href: '/ajustes', phoneOnly: true },
];

/**
 * La verificación que piden Banco, Citas y Trabajo, antes de prometer nada de ellos. Solo se invita
 * a quien no lo ha intentado o tiene que repetir.
 */
function VerifyInvite() {
  const { t } = useTranslation();
  const canStart = useSession((s) =>
    ['none', 'rejected'].includes(s.account?.verification ?? 'approved'),
  );
  const needsKyc = VERIFIED_PILLARS.filter(isCompiled);
  if (!canStart || !needsKyc.length) return null;
  return (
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
          onPress={() => router.navigate('/verificacion')}
        />
      }
    />
  );
}

/** Sin nada destacado todavía: accesos a los pilares de esta versión. */
function GettingStarted() {
  const { t } = useTranslation();
  const pillars = compiledPillars();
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
    </>
  );
}

/**
 * Inicio unificado (TRV-01, TRV-02; diseños m-trv-inicio y d-trv-inicio): las historias de Social,
 * lo más importante de cada pilar encendido (saldo de Banco, pedido de Comida y las novedades de
 * los demás) y, al final, unas pocas publicaciones de «Para ti» con un botón que lleva a Social. Un
 * punto en la campana si hay avisos sin ver.
 */
export default function Inicio() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const name = useSession((s) => s.account?.displayName);
  const today = useFormatDate({ weekday: 'long', day: 'numeric', month: 'long' })(
    useToday().toISOString(),
  );
  const { data, failed } = useFreshResource(centerApi.home);
  // La misma cuenta que el botón central: vistos en otro móvil, se apagan los dos a la vez.
  const unread = useFreshNotices((s) => s.unread);
  useEffect(() => {
    if (data) noticesUnread(data.unread, !!data.failed?.length);
  }, [data]);
  const unreadChats = useUnreadChats();
  // Con Social en la app, sus publicaciones ya están en el feed: no hace falta el resumen.
  const social = isCompiled('social');
  const cards = (data?.items ?? [])
    .filter((item) => !social || item.kind !== 'social.posts')
    // Una tarjeta por pilar, la más reciente: dos seguidas del mismo parecen un error.
    .filter((item, i, all) => all.findIndex((other) => other.topic === item.topic) === i);
  const own = PILLAR_SUMMARIES.filter(({ pillar }) => isCompiled(pillar));
  // Trabajo no cuenta: sin candidaturas ni ofertas a medida no enseña nada.
  const summaries =
    isCompiled('banco') || isCompiled('comida') || isCompiled('tienda') || cards.length > 0;
  const pillarCards = summaries ? (
    <View style={{ gap: space[3] }}>
      {own.map(({ pillar, Summary }) => (
        <Fragment key={pillar}>
          <Boundary resetKey={data}>
            <Summary />
          </Boundary>
          {/* Lo que un pilar pide va pegado a su tarjeta: una petición de dinero, bajo el saldo. */}
          {cards
            .filter((item) => item.topic === pillar)
            .map((item) => (
              <HomeCard key={item.kind} item={item} />
            ))}
        </Fragment>
      ))}
      {cards
        .filter((item) => !own.some(({ pillar }) => pillar === item.topic))
        .map((item) => (
          <HomeCard key={item.kind} item={item} />
        ))}
    </View>
  ) : null;
  const actions = (
    <>
      {desktop ? (
        <SearchField
          label={t('home.searchPlaceholder')}
          onPress={() => router.navigate('/buscar')}
        />
      ) : null}
      {HEADER_LINKS.filter((l) => !desktop || !l.phoneOnly).map((l) => {
        const notices = l.href === '/notificaciones' && unread > 0;
        const chats = l.href === '/mensajes' && unreadChats > 0;
        const label = notices
          ? t('center.unread', { count: unread })
          : chats
            ? t('messages.unreadChats', { count: unreadChats })
            : t(l.label);
        return (
          <IconButton
            key={l.label}
            icon={l.icon}
            label={label}
            filled={desktop}
            dot={notices || chats}
            onPress={() => router.navigate(l.href)}
          />
        );
      })}
    </>
  );
  return (
    <Screen
      onRefresh={refreshVisible}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={
        // La marca arriba y el saludo, grande, abriendo el feed.
        <ScreenHeader title="" brand={<Logo height={LOGO_HEIGHT} />} actions={actions} />
      }
    >
      {/* Saludo corto: lo que importa es lo que viene debajo. */}
      <View>
        <Text variant="bodySm" tone="inkMuted">
          {today.charAt(0).toUpperCase() + today.slice(1)}
        </Text>
        <Text variant="titleLg" accessibilityRole="header">
          {name ? t('home.greeting', { name: name.split(' ')[0] }) : t('home.greetingAnon')}
        </Text>
      </View>
      <VerifyInvite />
      {social ? (
        <SocialHomeFeed empty={summaries ? <></> : <GettingStarted />}>
          {pillarCards}
        </SocialHomeFeed>
      ) : (
        <>
          {pillarCards}
          {summaries ? null : <GettingStarted />}
        </>
      )}
    </Screen>
  );
}
