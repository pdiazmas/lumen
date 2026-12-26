import { Button, IconButton, ListItem, Sheet } from '@lumen/ui';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { socialApi } from './api';
import { Highlights } from './Highlights';
import { ProfileHeader, ProfileTabs, useProfileRefresh } from './ProfileHeader';
import { useFocusedResource } from '@/api/useFocusedResource';

export const profileLink = (username: string) => Linking.createURL(`social/perfil/${username}`);

/** Ajustes de Social: guardados, archivo, mejores amigos, seguridad y los de la cuenta. */
function SettingsSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const go = (
    path:
      | '/social/guardados'
      | '/social/archivo'
      | '/social/mejores-amigos'
      | '/social/eventos'
      | '/social/seguridad'
      | '/ajustes',
  ) => {
    onClose();
    router.push(path);
  };
  return (
    <Sheet visible title={t('social.settings')} onClose={onClose}>
      <View>
        <ListItem
          icon="guardar"
          title={t('social.saved')}
          chevron
          onPress={() => go('/social/guardados')}
        />
        <ListItem
          icon="clock"
          title={t('social.archiveTitle')}
          chevron
          onPress={() => go('/social/archivo')}
        />
        <ListItem
          icon="users"
          title={t('social.bestFriends')}
          chevron
          onPress={() => go('/social/mejores-amigos')}
        />
        <ListItem
          icon="calendario"
          title={t('social.events.title')}
          chevron
          onPress={() => go('/social/eventos')}
        />
        <ListItem
          icon="escudo-alerta"
          title={t('social.safetyTitle')}
          chevron
          onPress={() => go('/social/seguridad')}
        />
        <ListItem
          icon="ajustes"
          title={t('nav.ajustes')}
          chevron
          last
          onPress={() => go('/ajustes')}
        />
      </View>
    </Sheet>
  );
}

/** Perfil social propio (m-soc-perfil, SOC-01). */
export default function OwnProfile() {
  const { t } = useTranslation();
  const { data: profile, failed } = useFocusedResource(socialApi.own);
  const { round, refresh } = useProfileRefresh();
  const [settings, setSettings] = useState(false);
  return (
    <Screen
      onRefresh={refresh}
      failed={failed && !profile}
      loading={!profile && !failed}
      header={
        <ScreenHeader
          title={profile?.username ?? t('nav.social')}
          plain
          leading={<BackButton />}
          actions={
            <>
              <IconButton
                icon="guardar"
                size={23}
                label={t('social.saved')}
                onPress={() => router.push('/social/guardados')}
              />
              <IconButton
                icon="plusSquare"
                size={25}
                label={t('social.newPost')}
                onPress={() => router.push('/social/crear')}
              />
              <IconButton
                icon="menu"
                size={25}
                label={t('social.settings')}
                onPress={() => setSettings(true)}
              />
            </>
          }
        />
      }
    >
      {profile ? (
        <>
          <ProfileHeader profile={profile}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('social.editProfile')}
                  variant="secondary"
                  small
                  block
                  onPress={() => router.push('/social/editar')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('social.share')}
                  variant="secondary"
                  small
                  block
                  onPress={() =>
                    void Share.share({ message: profileLink(profile.username) }).catch(
                      () => undefined,
                    )
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('social.messages')}
                  variant="secondary"
                  small
                  block
                  onPress={() => router.push('/mensajes')}
                />
              </View>
            </View>
          </ProfileHeader>
          <Highlights accountId={profile.accountId} own />
          <ProfileTabs profile={profile} round={round} />
        </>
      ) : null}
      {settings ? <SettingsSheet onClose={() => setSettings(false)} /> : null}
    </Screen>
  );
}
