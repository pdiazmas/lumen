import {
  Avatar,
  Button,
  E2eNotice,
  EmptyState,
  StatusText,
  ListItem,
  Text,
  radius,
  space,
  useAnnouncement,
  useTheme,
} from '@lumen/ui';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { LOCAL_PARTICIPANT, type CallEngine } from '@/calls/engine';
import { useAction } from '@/api/useAction';
import type { ActiveCall, CallEnding, CallManager, CallState } from '@/calls/manager';
import { useCall } from '@/calls/useCall';
import { CALL_AVATAR, CallControls } from '@/features/calls/CallControls';
import { useLeaveCall } from '@/features/calls/useLeaveCall';
import { useStartCall } from '@/features/calls/useStartCall';
import { useNames } from '@/features/messaging/RichContent';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { clock } from '@/shell/clock';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

/** Lo que se lleva hablando: «12:04». */
function useElapsed(since: string | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  if (!since) return null;
  return clock(now - Date.parse(since));
}

/** Con vídeo la pantalla no se apaga; de voz sí puede. */
function KeepAwake() {
  useKeepAwake();
  return null;
}

function Tile({
  engine,
  id,
  name,
  fullName,
  solo,
}: {
  engine: CallEngine;
  /** Sin él, aún no ha entrado. */
  id?: string;
  name: string;
  /** El nombre de verdad si se lee «Tú»: de él salen las iniciales. */
  fullName?: string;
  /** En una llamada de voz entre dos, la otra persona sola y en grande; si pone la cámara, se ve. */
  solo?: boolean;
}) {
  const { colors } = useTheme();
  const { ParticipantVideo } = engine;
  return (
    <View
      accessible
      accessibilityLabel={name}
      style={{
        width: solo ? '100%' : '48%',
        aspectRatio: solo ? 1 : 3 / 4,
        borderRadius: radius.md,
        overflow: 'hidden',
        backgroundColor: solo ? undefined : colors.surface1,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Avatar name={fullName ?? name} size={solo ? CALL_AVATAR : undefined} />
      {id ? (
        <ParticipantVideo
          participantId={id}
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        />
      ) : null}
      {solo ? null : (
        <View
          style={{
            position: 'absolute',
            left: space[2],
            bottom: space[2],
            maxWidth: '90%',
            paddingHorizontal: space[2],
            borderRadius: radius.sm,
            backgroundColor: colors.surface0,
          }}
        >
          <Text variant="caption" numberOfLines={1}>
            {name}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Quien entró por el enlace espera aquí a que se le admita, o a que no (MSG-18). */
function Waiting({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const names = useNames(call.waiting);
  const admit = useAction((id: string) => calls.admit(id));
  return (
    <View>
      {call.waiting.map((id, i) => (
        <View key={id} style={{ gap: space[2], paddingBottom: space[3] }}>
          <ListItem title={t('calls.wantsToJoin', { name: names[i] ?? '' })} last />
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <Button
              label={t('calls.admit')}
              variant="solid"
              small
              onPress={admit.busy ? undefined : () => void admit.run(id)}
            />
            <Button
              label={t('calls.turnAway')}
              small
              variant="secondary"
              onPress={() => void calls.turnAway(id)}
            />
          </View>
        </View>
      ))}
      <StatusText message={admit.error} />
    </View>
  );
}

function InCall({
  calls,
  call,
  engine,
}: {
  calls: CallManager;
  call: ActiveCall;
  engine: CallEngine;
}) {
  const { t } = useTranslation();
  const title = usePeerName(call.peerId);
  const names = useNames(call.participants);
  const myName = useSession((s) => s.account?.displayName ?? s.account?.username);
  const readGroup = useCallback((r: MessagingRuntime) => r.group(call.peerId), [call.peerId]);
  const isGroup = !!useMessagingData(readGroup) || call.peerId === call.id;
  const solo = !isGroup && !call.video && !call.cameraOn;
  const elapsed = useElapsed(call.connectedAt);
  const status = {
    ringing: t('calls.connecting'),
    connecting: t('calls.connecting'),
    waiting: t('calls.waitingAdmit'),
    calling: t('calls.calling'),
    active: elapsed,
  }[call.phase];
  // El contador no se anuncia: el lector hablaría cada segundo.
  const talking = call.phase === 'active' ? t('calls.connected') : status;
  useAnnouncement(call.reconnecting ? t('calls.reconnecting') : talking);
  const waitingNames = useNames(call.waiting);
  useAnnouncement(
    call.waiting.length ? t('calls.wantsToJoin', { name: waitingNames[0] ?? '' }) : null,
  );
  return (
    <Screen
      header={<ScreenHeader title={call.video ? t('calls.videoCall') : t('calls.voiceCall')} />}
      footer={<CallControls calls={calls} call={call} />}
    >
      <View style={{ alignItems: 'center', gap: space[1] }}>
        {call.peerId === call.id ? null : (
          <Text variant="titleLg" align="center">
            {title}
          </Text>
        )}
        <Text tone="inkMuted">{call.reconnecting ? t('calls.reconnecting') : status}</Text>
      </View>
      {call.video || call.cameraOn ? <KeepAwake /> : null}
      <Waiting calls={calls} call={call} />
      <E2eNotice label={t('messages.e2e')} />
      {solo ? (
        <Tile engine={engine} id={call.participants[0]} name={title} solo />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {call.participants.map((id, i) => (
            <Tile key={id} engine={engine} id={id} name={names[i] ?? ''} />
          ))}
          <Tile
            engine={engine}
            id={LOCAL_PARTICIPANT}
            name={t('calls.you')}
            fullName={myName ?? undefined}
          />
        </View>
      )}
    </Screen>
  );
}

/** Cómo ha acabado una llamada que no llegó a hablarse, con quién era y cómo volver a llamar. */
function Ended({
  ending,
  last,
  onClose,
}: {
  ending: CallEnding;
  last: CallState['last'];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { start } = useStartCall();
  const name = usePeerName(last?.peerId ?? '');
  const title = t(`calls.ending.${ending}`);
  useAnnouncement(title);
  // De un enlace no hay a quién llamar: solo se puede volver a abrir.
  const again = last && ending !== 'linkEnded' && ending !== 'turnedAway' && !!name;
  return (
    <Screen header={<ScreenHeader title={t('calls.calls')} />}>
      <EmptyState
        icon="colgar"
        title={title}
        text={again ? name : undefined}
        action={
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {again ? (
              <Button
                label={t('calls.retry')}
                variant="secondary"
                onPress={() => start(last.peerId, last.mode, last.video, { replace: true })}
              />
            ) : null}
            <Button label={t('common.close')} onPress={onClose} />
          </View>
        }
      />
    </Screen>
  );
}

/** Llamada en curso (m-msg-llamada y m-msg-videollamada, MSG-17). Al colgar vuelve atrás. */
export default function LlamadaActual() {
  const { calls, call, ending, last } = useCall();
  const leave = useLeaveCall(!call && !ending);
  const close = useCallback(() => {
    calls?.forgetEnding();
    leave();
  }, [calls, leave]);
  if (calls && call) return <InCall calls={calls} call={call} engine={calls.engine} />;
  if (!ending) return null;
  return <Ended ending={ending} last={last} onClose={close} />;
}
