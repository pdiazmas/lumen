import { Avatar, IconButton, SecurityAlert, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { ActiveCall, CallManager } from '@/calls/manager';
import { useCall } from '@/calls/useCall';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { Screen } from '@/shell/Screen';

function Incoming({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const callerId = call.callerId ?? call.peerId;
  const caller = usePeerName(callerId);
  const group = usePeerName(call.peerId);
  const readChat = useCallback((r: MessagingRuntime) => r.chat(callerId), [callerId]);
  const known = useMessagingData(readChat)?.accepted ?? true;
  const answer = useAction((accept: boolean) => (accept ? calls.accept() : calls.decline()));
  return (
    <Screen
      header={null}
      footer={
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          <IconButton
            icon="colgar"
            label={t('calls.decline')}
            onPress={answer.busy ? undefined : () => void answer.run(false)}
          />
          <IconButton
            icon={call.video ? 'video' : 'telefono'}
            label={t('calls.answer')}
            filled
            onPress={answer.busy ? undefined : () => void answer.run(true)}
          />
        </View>
      }
    >
      <View style={{ alignItems: 'center', gap: space[2], paddingTop: space[8] }}>
        <Text tone="inkMuted">
          {call.video ? t('calls.incomingVideo') : t('calls.incomingCall')}
        </Text>
        <Avatar name={caller} large />
        <Text variant="titleMd">{caller}</Text>
        {call.peerId !== callerId ? <Text tone="inkMuted">{group}</Text> : null}
      </View>
      {known ? null : (
        <SecurityAlert tone="warning" title={t('calls.notContact')} text={t('calls.neverCodes')} />
      )}
      {answer.error ? <Text tone="danger">{t('calls.callFailed')}</Text> : null}
    </Screen>
  );
}

/** Llamada entrante (m-msg-llamada-entrante, MSG-17). Al aceptar pasa a la llamada; si deja de sonar, se cierra. */
export default function LlamadaEntrante() {
  const { calls, call } = useCall();
  const phase = call?.phase;
  const ringing = phase === 'ringing';
  useEffect(() => {
    if (!phase && router.canGoBack()) router.back();
    else if (phase && phase !== 'ringing') router.replace('/llamada/actual');
  }, [phase]);
  if (!calls || !call || !ringing) return null;
  return <Incoming calls={calls} call={call} />;
}
