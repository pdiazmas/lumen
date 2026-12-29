import type { ModeKey } from '@lumen/contracts';
import {
  Avatar,
  Button,
  EmptyState,
  IconButton,
  ListItem,
  Sheet,
  StatusText,
  Text,
  space,
} from '@lumen/ui';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { CallManager } from '@/calls/manager';
import { CallsGate } from '@/features/calls/CallsGate';
import { useStartCall } from '@/features/calls/useStartCall';
import { useChatParams } from '@/features/messaging/useChatParams';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import type { CallRecord } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { CopyButton } from '@/shell/CopyButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { clock } from '@/shell/clock';
import { useFormatDate } from '@/shell/useFormatDate';
import { dayOf, groupByDay } from '@/shell/days';
import { useToday } from '@/shell/useToday';

/** El enlace dice de quién es: quien entra solo acepta la clave de esa cuenta. */
const linkTo = (callId: string, mode: ModeKey, hostId: string) =>
  Linking.createURL(`llamada/${callId}`, { queryParams: { de: hostId, modo: mode } });

/** Lo que dura la sala de un enlace en el servidor. */
const LINK_TTL_MS = 24 * 60 * 60_000;

function CallRow({ call, last }: { call: CallRecord; last: boolean }) {
  const { t } = useTranslation();
  // El día ya lo dice el título del grupo: en hoy y ayer basta la hora.
  const time = useFormatDate({ timeStyle: 'short' });
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const when = dayOf(call.startedAt, useToday()) === 'earlier' ? date : time;
  const name = usePeerName(call.peerId);
  const { start } = useStartCall();
  // De un grupo del que ya no se es, la llamada se abriría y se cerraría al momento.
  const canCall = useMessagingData(
    useCallback((r: MessagingRuntime) => r.canCall(call.peerId, call.mode), [call]),
  );
  // El rato de timbre no cuenta; las llamadas anteriores a apuntarlo no dicen duración.
  const talked =
    call.connectedAt && call.endedAt
      ? clock(Date.parse(call.endedAt) - Date.parse(call.connectedAt))
      : undefined;
  const kind =
    call.outcome === 'answered'
      ? t(`calls.outcome.${call.direction}`)
      : t(`calls.outcome.${call.outcome}`);
  const subtitle = [kind, when(call.startedAt), talked];
  return (
    <ListItem
      leading={<Avatar name={name} />}
      title={name}
      subtitle={subtitle.filter(Boolean).join(' · ')}
      subtitleTone={call.outcome === 'missed' ? 'danger' : undefined}
      last={last}
      trailing={
        canCall === false ? undefined : (
          <IconButton
            icon={call.video ? 'video' : 'telefono'}
            label={t('calls.callBack', { name })}
            onPress={() => start(call.peerId, call.mode, call.video)}
          />
        )
      }
    />
  );
}

/** Enlace propio: se vuelve a abrir para compartirlo o entrar. */
function LinkRow({ call, last, onOpen }: { call: CallRecord; last: boolean; onOpen: () => void }) {
  const { t } = useTranslation();
  const when = useFormatDate({ day: 'numeric', month: 'short' });
  const [openedAt] = useState(Date.now);
  const expired = openedAt - Date.parse(call.startedAt) > LINK_TTL_MS;
  const date = when(call.startedAt);
  return (
    <ListItem
      icon="enlace"
      title={t('calls.linkTitle')}
      subtitle={expired ? `${date} · ${t('calls.linkExpired')}` : date}
      chevron={!expired}
      last={last}
      onPress={expired ? undefined : onOpen}
    />
  );
}

/** Enlace creado: se comparte por donde se quiera y se entra en la sala. */
function LinkSheet({
  callId,
  hostId,
  mode,
  onClose,
}: {
  callId: string;
  hostId: string;
  mode: ModeKey;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const link = linkTo(callId, mode, hostId);
  return (
    <Sheet visible title={t('calls.linkTitle')} onClose={onClose}>
      <Text variant="bodySm" selectable>
        {link}
      </Text>
      <Text tone="inkMuted">{t('calls.linkText')}</Text>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <CopyButton label={t('calls.copyLink')} text={link} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label={t('calls.shareLink')}
            variant="secondary"
            block
            onPress={() => void Share.share({ message: link })}
          />
        </View>
      </View>
      <Button
        label={t('calls.join')}
        block
        onPress={() => {
          onClose();
          router.push({
            pathname: '/llamada/[id]',
            params: { id: callId, de: hostId, modo: mode },
          });
        }}
      />
    </Sheet>
  );
}

interface CallsListProps {
  mode: ModeKey;
  accountId: string;
  calls: CallManager;
}

function CallsList({ mode, accountId, calls }: CallsListProps) {
  const today = useToday();
  const { t } = useTranslation();
  const history =
    useMessagingData(useCallback((r: MessagingRuntime) => r.callHistory(mode), [mode])) ?? [];
  const [link, setLink] = useState<string | null>(null);
  const create = useAction(async () => setLink((await calls.createLink(mode)) ?? null));
  return (
    <>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <Button
            label={t('calls.newCall')}
            variant="secondary"
            block
            onPress={() =>
              router.push({ pathname: '/mensajes/nuevo', params: { modo: mode, llamar: '1' } })
            }
          />
        </View>
        {/* En Citas solo se habla con un match: un enlace dejaría pedir paso a cualquiera. */}
        {mode === 'dating' ? null : (
          <View style={{ flex: 1 }}>
            <Button
              label={t('calls.createLink')}
              variant="secondary"
              block
              onPress={!create.busy ? () => void create.run() : undefined}
            />
          </View>
        )}
      </View>
      <StatusText message={create.error} />
      {history.length ? (
        groupByDay(history, (c) => c.startedAt, today).map(({ day, list }) => (
          <ListSection key={day} title={t(`center.${day}`)}>
            <View>
              {list.map((c, i) => {
                const last = i === list.length - 1;
                return c.outcome === 'link' ? (
                  <LinkRow key={c.id} call={c} last={last} onOpen={() => setLink(c.id)} />
                ) : (
                  <CallRow key={c.id} call={c} last={last} />
                );
              })}
            </View>
          </ListSection>
        ))
      ) : (
        <EmptyState icon="telefono" title={t('calls.noCalls')} text={t('calls.noCallsText')} />
      )}
      {link ? (
        <LinkSheet callId={link} hostId={accountId} mode={mode} onClose={() => setLink(null)} />
      ) : null}
    </>
  );
}

/** Llamadas (m-msg-llamadas, MSG-18): historial, llamada nueva y enlaces para unirse. */
export default function Llamadas() {
  const { t } = useTranslation();
  const { mode } = useChatParams();
  return (
    <Screen header={<ScreenHeader title={t('calls.calls')} leading={<BackButton />} />}>
      <CallsGate>
        {(runtime, calls) => <CallsList mode={mode} accountId={runtime.accountId} calls={calls} />}
      </CallsGate>
    </Screen>
  );
}
