import { Avatar, SecurityAlert, Text, space } from '@lumen/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { ActiveCall, CallManager } from '@/calls/manager';
import { useCall } from '@/calls/useCall';
import { CALL_AVATAR, CallButton } from '@/features/calls/CallControls';
import { useLeaveCall } from '@/features/calls/useLeaveCall';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { Screen } from '@/shell/Screen';

function Incoming({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const callerId = call.callerId ?? call.peerId;
  const callerName = usePeerName(callerId);
  const group = usePeerName(call.peerId);
  const who = useMessagingData(
    useCallback(
      async (r: MessagingRuntime) => ({
        known: await r.knows(callerId, call.mode),
        hidden: await r.isHidden(call.peerId, call.mode),
      }),
      [callerId, call.peerId, call.mode],
    ),
  );
  // De un chat oculto no se dice quién llama: el móvil puede estar a la vista de cualquiera.
  const caller = who?.hidden ? t('calls.hiddenCaller') : callerName;
  const answer = useAction((run: () => Promise<void>) => run());
  const press = (run: () => Promise<void>) =>
    answer.busy ? undefined : () => void answer.run(run);
  return (
    <Screen
      header={null}
      footer={
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          <CallButton
            icon="colgar"
            label={t('calls.decline')}
            caption={t('calls.decline')}
            tone="danger"
            onPress={press(() => calls.decline())}
          />
          {call.video ? (
            <CallButton
              icon="telefono"
              label={t('calls.answerVoice')}
              caption={t('calls.short.voice')}
              filled
              onPress={press(() => calls.accept({ camera: false }))}
            />
          ) : null}
          <CallButton
            icon={call.video ? 'video' : 'telefono'}
            label={t('calls.answer')}
            caption={t('calls.answer')}
            tone="brand"
            onPress={press(() => calls.accept())}
          />
        </View>
      }
    >
      <View style={{ alignItems: 'center', gap: space[2], paddingTop: space[8] }}>
        <Text tone="inkMuted">
          {call.video ? t('calls.incomingVideo') : t('calls.incomingCall')}
        </Text>
        <Avatar name={caller} size={CALL_AVATAR} />
        <Text variant="titleMd" align="center">
          {caller}
        </Text>
        {call.mode === 'dating' ? <Text tone="inkMuted">{t('modes.dating')}</Text> : null}
        {call.peerId !== callerId && !who?.hidden ? <Text tone="inkMuted">{group}</Text> : null}
      </View>
      {who?.known === false ? (
        <SecurityAlert tone="warning" title={t('calls.notContact')} text={t('calls.neverCodes')} />
      ) : null}
    </Screen>
  );
}

/** Llamada entrante (m-msg-llamada-entrante, MSG-17). Al aceptar pasa a la llamada; si deja de sonar, se cierra. */
export default function LlamadaEntrante() {
  const { calls, call, ending } = useCall();
  const ringing = call?.phase === 'ringing';
  // Al contestar se queda la pantalla de la llamada, que también cuenta si no se ha podido conectar.
  const answered = (!!call && !ringing) || !!ending;
  useLeaveCall(!call && !ending);
  useFocusEffect(
    useCallback(() => {
      if (answered) router.replace('/llamada/actual');
    }, [answered]),
  );
  if (!calls || !call || !ringing) return null;
  return <Incoming calls={calls} call={call} />;
}
