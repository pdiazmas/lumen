import { Avatar, Button, ListItem, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { track } from '@/analytics/track';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { CopyButton } from '@/shell/CopyButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { plusApi } from './api';
import { inviteLink } from './pendingInvite';

/** Invita a tus amigos (m-trv-invitar, TRV-13): tu enlace y en qué punto está cada invitación. */
export default function Invite() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { data, failed, reload } = useFocusedResource(plusApi.invitations);
  const link = data?.code ? inviteLink(data.code) : null;
  const reward = euros(data?.rewardCents ?? 0);

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('invite.title')} leading={<BackButton />} />}
    >
      {data ? (
        <View style={{ alignItems: 'center', gap: space[2] }}>
          <Text variant="amountXl">{reward}</Text>
          <Text tone="inkMuted" align="center">
            {t('invite.reward')}
          </Text>
          {link ? (
            <Text variant="mono" align="center" selectable style={{ alignSelf: 'stretch' }}>
              {link.replace('https://', '')}
            </Text>
          ) : (
            <Text tone="inkMuted">{t('invite.needUsername')}</Text>
          )}
        </View>
      ) : null}
      {link ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <View style={{ flexGrow: 1 }}>
            <CopyButton label={t('invite.copy')} text={link} />
          </View>
          <View style={{ flexGrow: 1 }}>
            <Button
              label={t('invite.share')}
              icon="compartir"
              block
              onPress={() => {
                track('invitacion.compartida', 'nucleo');
                void Share.share({ message: t('invite.message', { link }) });
              }}
            />
          </View>
        </View>
      ) : null}
      {data && data.invitations.length > 0 ? (
        <ListSection title={t('invite.yours')}>
          {data.invitations.map((inv, i) => (
            <ListItem
              key={inv.profile.accountId}
              leading={
                <Avatar
                  name={inv.profile.displayName ?? inv.profile.username}
                  verified={inv.profile.verified}
                />
              }
              title={inv.profile.displayName ?? `@${inv.profile.username}`}
              subtitle={t(`invite.status.${inv.status}`)}
              trailing={
                <Text variant="bodySm" tone={inv.rewardCents ? 'success' : 'inkMuted'}>
                  {inv.rewardCents
                    ? `+${euros(inv.rewardCents)}`
                    : t(inv.status === 'pendiente' ? 'invite.pending' : 'invite.overLimit')}
                </Text>
              }
              last={i === data.invitations.length - 1}
            />
          ))}
        </ListSection>
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('invite.walletNote')}
      </Text>
    </Screen>
  );
}
