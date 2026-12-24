import { Avatar, Button, ListItem, Text, space } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import type { IconName } from '@lumen/ui';

interface Entry {
  icon: IconName;
  title: string;
  subtitle?: string;
  href: Href;
}

function Entries({ title, entries }: { title: string; entries: Entry[] }) {
  return (
    <ListSection title={title}>
      {entries.map((e, i) => (
        <ListItem
          key={e.title}
          icon={e.icon}
          title={e.title}
          subtitle={e.subtitle}
          chevron
          last={i === entries.length - 1}
          onPress={() => router.push(e.href)}
        />
      ))}
    </ListSection>
  );
}

/** Ajustes (m-nuc-ajustes, NUC-16): perfil, cuenta y preferencias. */
export default function Ajustes() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const name = account?.displayName ?? account?.username ?? '';
  const handle = account?.username ? `@${account.username}` : '';
  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    // La sesión se cierra también en el servidor; sin conexión, al menos se borra de este móvil.
    const current = (await accountApi.sessions().catch(() => [])).find((s) => s.current);
    if (current) await accountApi.closeSession(current.id).catch(() => undefined);
    await useSession.getState().signOut();
  };

  return (
    <Screen header={<ScreenHeader title={t('settings.title')} big leading={<BackButton />} />}>
      {account ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Avatar name={name} verified={account.verified} />
          <View style={{ flex: 1 }}>
            <Text variant="titleSm">{name}</Text>
            <Text variant="bodySm" tone="inkMuted">
              {account.verified ? `${handle} · ${t('kyc.verified')}` : handle}
            </Text>
          </View>
        </View>
      ) : null}
      <Entries
        title={t('settings.account')}
        entries={[
          {
            icon: 'social',
            title: t('modes.privacyTitle'),
            subtitle: t('settings.modesSub'),
            href: '/ajustes/modos',
          },
          {
            icon: 'escudo-alerta',
            title: t('security.title'),
            subtitle: t('settings.securitySub'),
            href: '/seguridad',
          },
          {
            icon: 'candado',
            title: t('privacy.centerTitle'),
            subtitle: t('settings.privacySub'),
            href: '/privacidad',
          },
          { icon: 'estrella', title: t('plus.title'), href: '/ajustes/plus' },
          { icon: 'compartir', title: t('invite.title'), href: '/ajustes/invitar' },
        ]}
      />
      <Entries
        title={t('settings.preferences')}
        entries={[
          {
            icon: 'notificacion',
            title: t('safety.notifications'),
            href: '/ajustes/notificaciones',
          },
          { icon: 'luna', title: t('settings.languageTheme'), href: '/ajustes/idioma' },
          { icon: 'ver', title: t('accessibility.title'), href: '/ajustes/accesibilidad' },
        ]}
      />
      <Entries
        title={t('settings.help')}
        entries={[
          { icon: 'chat', title: t('support.title'), href: '/ayuda' },
          { icon: 'documento', title: t('legal.title'), href: '/legal' },
        ]}
      />
      <Button label={t('settings.signOut')} variant="secondary" onPress={() => setLeaving(true)} />
      {leaving ? (
        <ConfirmSheet
          title={t('settings.signOut')}
          text={t('settings.signOutText')}
          onConfirm={signOut}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </Screen>
  );
}
