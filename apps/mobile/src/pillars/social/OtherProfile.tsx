import { IconButton, ListItem, Sheet, Text, Button, EmptyState, StatusText } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { blockAccount } from '@/messaging/blockAccount';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { controlsApi, socialApi } from './api';
import { FollowButton } from './FollowButton';
import { markQuieted } from './quietedAuthors';
import { leave } from './navigation';
import { Highlights } from './Highlights';
import { ProfileHeader, ProfileTabs, useProfileRefresh } from './ProfileHeader';
import { nameOf } from './profileName';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useSession } from '@/state/session';

function MoreSheet({
  accountId,
  name,
  onClose,
}: {
  accountId: string;
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const block = useAction(async () => {
    await blockAccount(accountId);
    markQuieted(accountId);
    onClose();
    leave();
  });
  // Restringir no se nota en el perfil: aquí se ve si ya lo está y se puede quitar.
  const { data } = useResource(controlsApi.restricted);
  const restricted = data?.accounts.some((a) => a.accountId === accountId) ?? false;
  const restrict = useAction(async () => {
    await controlsApi.restrict(accountId, !restricted);
    onClose();
  });
  const { data: quiet } = useResource(controlsApi.muted);
  const muted = quiet?.accounts.some((a) => a.accountId === accountId) ?? false;
  const mute = useAction(async () => {
    await controlsApi.mute(accountId, !muted);
    if (!muted) markQuieted(accountId);
    onClose();
  });
  const error = block.error ?? restrict.error ?? mute.error;
  // Bloquear deja de seguiros y no se recupera al desbloquear: se confirma.
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  if (confirmingBlock) {
    return (
      <Sheet visible title={t('messages.blockName', { name })} onClose={onClose}>
        <Text tone="inkMuted">{t('messages.blockConfirmText')}</Text>
        <StatusText message={error} />
        <Button
          label={t('messages.block')}
          variant="danger"
          block
          loading={block.busy}
          onPress={() => void block.run()}
        />
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </Sheet>
    );
  }
  return (
    <Sheet visible title={name} onClose={onClose}>
      <View>
        <ListItem
          icon="silencio"
          title={t(muted ? 'social.unmuteName' : 'social.muteName', { name })}
          subtitle={t('social.mutedText')}
          onPress={mute.busy || !quiet ? undefined : () => void mute.run()}
        />
        <ListItem
          icon="candado"
          title={t(restricted ? 'social.unrestrictName' : 'social.restrictName', { name })}
          subtitle={t('social.restrictedText')}
          onPress={restrict.busy || !data ? undefined : () => void restrict.run()}
        />
        <ListItem
          icon="escudo-alerta"
          title={t('social.report.cuenta')}
          onPress={() => {
            onClose();
            router.push({
              pathname: '/seguridad/denunciar/[cuenta]',
              params: { cuenta: accountId },
            });
          }}
        />
        <ListItem
          icon="block"
          title={t('messages.blockName', { name })}
          last
          onPress={() => setConfirmingBlock(true)}
        />
      </View>
      <StatusText message={error} />
    </Sheet>
  );
}

/** Perfil de otra persona (m-soc-perfil-ajeno, SOC-01, SOC-02); el propio se abre en su vista, con Editar en vez de Seguir. */
export default function OtherProfile() {
  const username = useLocalSearchParams<{ usuario?: string }>().usuario ?? '';
  const mine = useSession((s) => s.account?.username);
  if (mine && username.toLowerCase() === mine) return <Redirect href="/social/perfil" />;
  return <Profile username={username} />;
}

function Profile({ username }: { username: string }) {
  const { t } = useTranslation();
  const load = useCallback(() => socialApi.profile(username), [username]);
  const { data: profile, failed, missing, reload } = useFocusedResource(load);
  const { round, refresh } = useProfileRefresh();
  const [more, setMore] = useState(false);
  const name = profile ? nameOf(profile) : '';
  const mutuals = profile?.mutuals;
  const mutualsText =
    mutuals?.names[0] &&
    (mutuals.names.length + mutuals.others > 1
      ? t('social.mutualsMany', {
          name: mutuals.names[0],
          count: mutuals.names.length + mutuals.others - 1,
        })
      : t('social.mutualsOne', { name: mutuals.names[0] }));
  return (
    <Screen
      loading={!profile && !failed}
      failed={failed && !missing && !profile}
      onRefresh={refresh}
      header={
        <ScreenHeader
          title={username}
          plain
          leading={<BackButton />}
          actions={
            profile ? (
              <IconButton icon="mas" label={t('social.more')} onPress={() => setMore(true)} />
            ) : null
          }
        />
      }
    >
      {missing && !profile ? <EmptyState icon="perfil" title={t('social.notFound')} /> : null}
      {profile ? (
        <>
          <ProfileHeader profile={profile}>
            {mutualsText ? (
              <Text variant="bodySm" tone="inkMuted">
                {mutualsText}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={{ flex: 1 }}>
                <FollowButton
                  accountId={profile.accountId}
                  state={profile.relation.following}
                  isPrivate={profile.private}
                  followsYou={profile.relation.followsYou}
                  primary
                  small
                  block
                  onChange={() => void reload()}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('social.message')}
                  variant="secondary"
                  small
                  block
                  onPress={() =>
                    router.push({
                      pathname: '/mensajes/[id]',
                      params: { id: profile.accountId, modo: 'social' },
                    })
                  }
                />
              </View>
            </View>
          </ProfileHeader>
          {profile.locked ? null : <Highlights accountId={profile.accountId} />}
          <ProfileTabs profile={profile} round={round} />
          {more ? (
            <MoreSheet accountId={profile.accountId} name={name} onClose={() => setMore(false)} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
