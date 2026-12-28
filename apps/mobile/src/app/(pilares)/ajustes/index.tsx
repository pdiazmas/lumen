import { Avatar, Button, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { signOutHere } from '@/api/signOutHere';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { useSettingsGroups, type SettingsGroup } from '@/shell/settingsGroups';

function Entries({ title, entries }: SettingsGroup) {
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
  const groups = useSettingsGroups();
  const [leaving, setLeaving] = useState(false);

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
      {groups.map((group) => (
        <Entries key={group.title} {...group} />
      ))}
      <Button label={t('settings.signOut')} variant="secondary" onPress={() => setLeaving(true)} />
      {leaving ? (
        <ConfirmSheet
          title={t('settings.signOut')}
          text={t('settings.signOutText')}
          onConfirm={signOutHere}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </Screen>
  );
}
