import { IconButton, ListItem, Sheet, Text, Button, EmptyState, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { controlsApi, socialApi } from './api';
import { FollowButton } from './FollowButton';
import { Highlights } from './Highlights';
import { nameOf, ProfileHeader, ProfileTabs } from './ProfileHeader';
import { ReportSheet } from './ReportSheet';
import { useFocusedResource } from '@/api/useFocusedResource';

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
  const [report, setReport] = useState(false);
  const block = useAction(async () => {
    await safetyApi.block(accountId);
    onClose();
    router.back();
  });
  const restrict = useAction(async () => {
    await controlsApi.restrict(accountId, true);
    onClose();
  });
  if (report)
    return <ReportSheet target={{ kind: 'cuenta', targetId: accountId }} onClose={onClose} />;
  const error = block.error ?? restrict.error;
  return (
    <Sheet visible title={name} onClose={onClose}>
      <View>
        <ListItem
          icon="candado"
          title={t('social.restrictName', { name })}
          subtitle={t('social.restrictedText')}
          onPress={restrict.busy ? undefined : () => void restrict.run()}
        />
        <ListItem
          icon="escudo-alerta"
          title={t('social.report.cuenta')}
          onPress={() => setReport(true)}
        />
        <ListItem
          icon="cerrar"
          title={t('messages.blockName', { name })}
          last
          onPress={block.busy ? undefined : () => void block.run()}
        />
      </View>
      {error ? <Text tone="danger">{error}</Text> : null}
    </Sheet>
  );
}

/** Perfil de otra persona (m-soc-perfil-ajeno, SOC-01, SOC-02). */
export default function OtherProfile() {
  const { t } = useTranslation();
  const username = useLocalSearchParams<{ usuario?: string }>().usuario ?? '';
  const load = useCallback(() => socialApi.profile(username), [username]);
  const { data: profile, failed, reload } = useFocusedResource(load);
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
      header={
        <ScreenHeader
          title={username}
          leading={<BackButton />}
          actions={
            profile ? (
              <IconButton icon="mas" label={t('social.more')} onPress={() => setMore(true)} />
            ) : null
          }
        />
      }
    >
      {failed && !profile ? <EmptyState icon="perfil" title={t('social.notFound')} /> : null}
      {profile ? (
        <>
          <ProfileHeader profile={profile}>
            {mutualsText ? (
              <Text variant="bodySm" tone="inkMuted">
                {mutualsText}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <View style={{ flex: 1 }}>
                <FollowButton
                  accountId={profile.accountId}
                  state={profile.relation.following}
                  followsYou={profile.relation.followsYou}
                  primary
                  block
                  onChange={() => void reload()}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t('social.message')}
                  variant="secondary"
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
          <ProfileTabs profile={profile} />
          {more ? (
            <MoreSheet accountId={profile.accountId} name={name} onClose={() => setMore(false)} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
