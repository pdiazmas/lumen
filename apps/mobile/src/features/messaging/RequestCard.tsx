import type { ModeKey } from '@lumen/contracts';
import { Button, Card, ErrorText, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { blockAccount } from '@/messaging/blockAccount';
import { useAction } from '@/api/useAction';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { ConfirmSheet } from '@/shell/ConfirmSheet';

interface RequestCardProps {
  runtime: MessagingRuntime;
  peerId: string;
  mode: ModeKey;
}

/** Quién escribe por primera vez o, si es un grupo, quién te ha metido en él. */
async function requestOf(r: MessagingRuntime, peerId: string, mode: ModeKey) {
  const group = await r.group(peerId);
  if (!group) return { group: null, person: await r.profile(peerId) };
  const joined = (await r.thread(mode, peerId)).find(
    ({ body }) =>
      body.kind === 'system' &&
      (body.event === 'created' || body.targetIds.includes(r.accountId)) &&
      body.actorId !== r.accountId,
  );
  const inviter = joined?.body.kind === 'system' ? joined.body.actorId : null;
  return { group, person: inviter ? await r.profile(inviter).catch(() => null) : null };
}

/** Solicitud de mensaje (m-msg-solicitudes, MSG-33): aceptar, borrar o bloquear a quien la manda. */
export function RequestCard({ runtime, peerId, mode }: RequestCardProps) {
  const { t } = useTranslation();
  const read = useCallback((r: MessagingRuntime) => requestOf(r, peerId, mode), [peerId, mode]);
  const request = useMessagingData(read);
  const profile = request?.person;
  const groupName = request?.group && (request.group.name || t('messages.unnamedGroup'));
  const [blocking, setBlocking] = useState(false);
  const name = profile?.displayName ?? (profile ? `@${profile.username}` : '');
  const decline = useAction(async () => {
    await runtime.decline(peerId, mode);
    router.back();
  });
  const details = profile
    ? [
        `@${profile.username}`,
        profile.verified ? t('messages.verifiedAccount') : t('messages.unverified'),
      ]
    : [];
  return (
    <Card
      title={
        groupName
          ? t(profile ? 'messages.addedToGroupBy' : 'messages.addedToGroup', {
              who: name,
              name: groupName,
            })
          : t('messages.wantsToWrite', { name })
      }
      description={details.join(' · ')}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <View style={{ flexGrow: 1 }}>
          <Button
            block
            label={t('messages.acceptRequest')}
            small
            onPress={() => void runtime.accept(peerId)}
          />
        </View>
        <View style={{ flexGrow: 1 }}>
          <Button
            block
            label={t('messages.decline')}
            small
            variant="secondary"
            disabled={decline.busy}
            onPress={() => void decline.run()}
          />
        </View>
        {profile ? (
          <View style={{ flexGrow: 1 }}>
            <Button
              block
              label={t('messages.block')}
              small
              variant="secondary"
              onPress={() => setBlocking(true)}
            />
          </View>
        ) : null}
      </View>
      {decline.error ? <ErrorText>{decline.error}</ErrorText> : null}
      {blocking && profile ? (
        <ConfirmSheet
          title={t('messages.blockName', { name })}
          text={t('messages.blockConfirmText')}
          onClose={() => setBlocking(false)}
          onConfirm={async () => {
            await blockAccount(profile.accountId);
            await runtime.decline(peerId, mode);
            router.back();
          }}
        />
      ) : null}
    </Card>
  );
}
