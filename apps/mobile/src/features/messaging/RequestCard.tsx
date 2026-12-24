import type { ModeKey } from '@lumen/contracts';
import { Button, Card, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

interface RequestCardProps {
  runtime: MessagingRuntime;
  peerId: string;
  mode: ModeKey;
}

/** Solicitud de mensaje (m-msg-solicitudes, MSG-33): aceptar, borrar o bloquear. */
export function RequestCard({ runtime, peerId, mode }: RequestCardProps) {
  const { t } = useTranslation();
  const read = useCallback((r: MessagingRuntime) => r.profile(peerId), [peerId]);
  const profile = useMessagingData(read);
  const name = profile?.displayName ?? (profile ? `@${profile.username}` : '');
  const decline = useAction(async (block: boolean) => {
    if (block) await safetyApi.block(peerId);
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
    <Card title={t('messages.wantsToWrite', { name })} description={details.join(' · ')}>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <Button
            block
            label={t('messages.acceptRequest')}
            small
            onPress={() => void runtime.accept(peerId)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            block
            label={t('messages.decline')}
            small
            variant="secondary"
            onPress={decline.busy ? undefined : () => void decline.run(false)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            block
            label={t('messages.block')}
            small
            variant="secondary"
            onPress={decline.busy ? undefined : () => void decline.run(true)}
          />
        </View>
      </View>
    </Card>
  );
}
