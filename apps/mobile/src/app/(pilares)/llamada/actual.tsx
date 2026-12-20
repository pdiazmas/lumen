import { Avatar, Button, E2eNotice, ListItem, Text, radius, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { LOCAL_PARTICIPANT, type CallEngine } from '@/calls/engine';
import type { ActiveCall, CallManager } from '@/calls/manager';
import { useCall } from '@/calls/useCall';
import { CallControls } from '@/features/calls/CallControls';
import { useNames } from '@/features/messaging/RichContent';
import { usePeerName } from '@/features/messaging/usePeerName';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Minutos y segundos desde que se conectó: «12:04». */
function useElapsed(since: string | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  if (!since) return null;
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function Tile({ engine, id, name }: { engine: CallEngine; id: string; name: string }) {
  const { colors } = useTheme();
  const { ParticipantVideo } = engine;
  return (
    <View
      accessible
      accessibilityLabel={name}
      style={{
        width: '48%',
        aspectRatio: 3 / 4,
        borderRadius: radius.md,
        overflow: 'hidden',
        backgroundColor: colors.surface2,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Avatar name={name} />
      <ParticipantVideo
        participantId={id}
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
      />
      <View style={{ position: 'absolute', left: space[2], bottom: space[2] }}>
        <Text variant="caption">{name}</Text>
      </View>
    </View>
  );
}

/** Quien entró por el enlace espera aquí a que se le admita (MSG-18). */
function Waiting({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const names = useNames(call.waiting);
  return (
    <View>
      {call.waiting.map((id, i) => (
        <ListItem
          key={id}
          title={t('calls.wantsToJoin', { name: names[i] ?? '' })}
          last={i === call.waiting.length - 1}
          trailing={<Button label={t('calls.admit')} small onPress={() => void calls.admit(id)} />}
        />
      ))}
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
  const elapsed = useElapsed(call.connectedAt);
  const status =
    call.phase === 'waiting'
      ? t('calls.waitingAdmit')
      : call.phase === 'calling'
        ? t('calls.calling')
        : [elapsed, t('calls.callEncrypted')].filter(Boolean).join(' · ');
  return (
    <Screen
      header={<ScreenHeader title={call.video ? t('calls.videoCall') : t('calls.voiceCall')} />}
      footer={<CallControls calls={calls} call={call} />}
    >
      <View style={{ alignItems: 'center', gap: space[1] }}>
        {call.peerId === call.id ? null : <Text variant="titleLg">{title}</Text>}
        <Text tone="inkMuted">{status}</Text>
      </View>
      <E2eNotice label={t('messages.e2e')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {call.participants.map((id, i) => (
          <Tile key={id} engine={engine} id={id} name={names[i] ?? ''} />
        ))}
        <Tile engine={engine} id={LOCAL_PARTICIPANT} name={t('calls.you')} />
      </View>
      <Waiting calls={calls} call={call} />
    </Screen>
  );
}

/** Llamada en curso (m-msg-llamada y m-msg-videollamada, MSG-17). Al colgar vuelve atrás. */
export default function LlamadaActual() {
  const { calls, call } = useCall();
  const ended = !call;
  useEffect(() => {
    if (ended && router.canGoBack()) router.back();
  }, [ended]);
  if (!calls || !call) return null;
  return <InCall calls={calls} call={call} engine={calls.engine} />;
}
