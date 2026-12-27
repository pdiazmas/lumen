import type { AnalyticsArea, ModeKey } from '@lumen/contracts';
import { Button, IconButton, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { track } from '@/analytics/track';
import { useAction } from '@/api/useAction';
import { CallButtons } from '@/features/calls/CallButtons';
import { AttachSheet } from '@/features/messaging/AttachSheet';
import type { ChatScope } from '@/features/messaging/ChatSettingsScreen';
import { EventSheet, PollSheet } from '@/features/messaging/ComposeSheets';
import { Composer, type Draft } from '@/features/messaging/Composer';
import { HiddenGate } from '@/features/messaging/HiddenGate';
import { MessageActions } from '@/features/messaging/MessageActions';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { ReportSheet } from '@/features/messaging/ReportSheet';
import { RequestCard } from '@/features/messaging/RequestCard';
import { Thread } from '@/features/messaging/Thread';
import { useChatPaused } from '@/features/messaging/useChatPaused';
import { useBlocked } from '@/features/messaging/useBlocked';
import { useChatParams } from '@/features/messaging/useChatParams';
import { useChatShortcuts } from '@/features/messaging/useChatShortcuts';
import { usePeerName } from '@/features/messaging/usePeerName';
import { canSend, memberIds } from '@/messaging/groups';
import { isScreened } from '@/messaging/hiddenKind';
import { FileTooLargeError } from '@/messaging/media';
import type { MessagingRuntime, OutgoingFile } from '@/messaging/runtime';
import { NotSentError, sendErrorKey } from '@/messaging/sendFailure';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { useLeavePerson } from '@/shell/navigation';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SHEET_CLOSE_MS } from '@/features/messaging/sheetClose';
import { useFormatBytes } from '@/shell/useFormatBytes';

const MODE_AREA: Record<ModeKey, AnalyticsArea> = {
  social: 'social',
  dating: 'citas',
  work: 'trabajo',
};

/** Pie de un chat en el que no se puede escribir: dice por qué. */
function ClosedFooter({ text }: { text: string }) {
  return (
    <Text tone="inkMuted" align="center">
      {text}
    </Text>
  );
}

function ChatScreen({ runtime, peerId, mode }: ChatScope) {
  const { t } = useTranslation();
  const formatBytes = useFormatBytes();
  const leave = useLeavePerson(peerId, '/mensajes');
  const [draft, setDraft] = useState<Draft>({ kind: 'new' });
  const [actionsFor, setActionsFor] = useState<StoredMessage | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [composing, setComposing] = useState<'poll' | 'event' | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<StoredMessage | null>(null);
  const [reported, setReported] = useState(false);
  const [blocked, setBlocked] = useBlocked(peerId);
  // Lo que se acaba de enviar se ve siempre, aunque se estuviera leyendo más arriba.
  const [sent, setSent] = useState(0);
  const onSent = () => setSent((n) => n + 1);
  const peerName = usePeerName(peerId);
  useEffect(() => track('mensajes.chat-abierto', MODE_AREA[mode]), [peerId, mode]);
  const readGroup = useCallback((r: MessagingRuntime) => r.group(peerId), [peerId]);
  const group = useMessagingData(readGroup);
  const readChat = useCallback((r: MessagingRuntime) => r.chat(peerId, mode), [peerId, mode]);
  const chat = useMessagingData(readChat);
  const shortcuts = useChatShortcuts(peerId, group === null, mode);
  const paused = useChatPaused(peerId, mode);
  const canReply =
    !!chat?.accepted && !blocked && !paused && (!group || canSend(group, runtime.accountId));

  const failed = (error: unknown) =>
    setSendError(
      error instanceof FileTooLargeError
        ? t('messages.tooLarge', { size: formatBytes(error.maxBytes) })
        : t(sendErrorKey(error), { name: peerName }),
    );
  const sendRich = useAction(async (body: Parameters<MessagingRuntime['send']>[2]) => {
    setSendError(null);
    try {
      await runtime.send(peerId, mode, body);
    } catch (error) {
      failed(error);
      // La hoja sigue abierta con lo escrito, salvo que ya esté en el chat como «No enviado».
      if (!(error instanceof NotSentError)) return;
    }
    setComposing(null);
    onSent();
  });
  const sendFile = async (pick: () => Promise<OutgoingFile | null>, viewOnce = false) => {
    setSendError(null);
    try {
      const file = await pick();
      if (!file) return;
      const replyTo = draft.kind === 'reply' ? draft.target.id : undefined;
      const sending = runtime.sendFile(peerId, mode, file, { viewOnce, replyTo });
      setDraft({ kind: 'new' });
      onSent();
      await sending;
    } catch (error) {
      failed(error);
    }
  };
  /** La hoja nace sin el error de lo anterior. */
  const compose = (kind: 'poll' | 'event') => {
    setSendError(null);
    setComposing(kind);
  };
  const openInfo = () =>
    group
      ? router.push({ pathname: '/mensajes/grupo/[id]', params: { id: peerId } })
      : router.push({
          pathname: '/mensajes/contacto/[id]',
          params: { id: peerId, modo: mode },
        });

  return (
    <Screen
      followEnd
      followKey={sent}
      tight
      header={
        <ScreenHeader
          title={peerName}
          onTitlePress={openInfo}
          leading={<BackButton />}
          actions={
            <>
              {blocked || paused ? null : <CallButtons peerId={peerId} mode={mode} />}
              <IconButton
                icon="ajustes"
                label={t(group ? 'messages.groupInfo' : 'messages.contactInfo')}
                onPress={openInfo}
              />
            </>
          }
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          {reported ? <ClosedFooter text={t('messages.reportDone')} /> : null}
          {blocked ? (
            <>
              <ClosedFooter text={t('messages.youBlocked', { name: peerName })} />
              <Button
                label={t('messages.unblock')}
                variant="ghost"
                small
                centered
                onPress={() => router.push('/privacidad/bloqueados')}
              />
            </>
          ) : paused ? (
            <ClosedFooter text={t('messages.paused')} />
          ) : chat && !chat.accepted ? (
            <RequestCard runtime={runtime} peerId={peerId} mode={mode} />
          ) : group && !canSend(group, runtime.accountId) ? (
            <ClosedFooter
              text={t(group.left ? 'messages.youLeft' : 'messages.onlyAdminsCanSend')}
            />
          ) : (
            <Composer
              runtime={runtime}
              peerId={peerId}
              mode={mode}
              members={group ? memberIds(group) : undefined}
              draft={draft}
              onDraftDone={() => setDraft({ kind: 'new' })}
              onSent={onSent}
              onAttach={() => setAttaching(true)}
              sendFile={sendFile}
              error={composing ? null : sendError}
              onError={setSendError}
            />
          )}
        </View>
      }
    >
      <Thread
        runtime={runtime}
        peerId={peerId}
        mode={mode}
        group={group}
        canReply={canReply}
        onActions={setActionsFor}
      />
      <MessageActions
        // Cada mensaje empieza por sus acciones, aunque en otro se llegara a confirmar el borrado.
        key={actionsFor?.id}
        runtime={runtime}
        message={actionsFor}
        canReply={canReply}
        onClose={() => setActionsFor(null)}
        onReply={(target) => setDraft({ kind: 'reply', target })}
        onEdit={(target) => setDraft({ kind: 'edit', target })}
        onForward={(target) =>
          router.push({ pathname: '/mensajes/nuevo', params: { modo: mode, reenviar: target.id } })
        }
        onReport={(target) => setTimeout(() => setReporting(target), SHEET_CLOSE_MS)}
      />
      {reporting ? (
        <ReportSheet
          runtime={runtime}
          message={reporting}
          onClose={() => setReporting(null)}
          onDone={(alsoBlocked) => {
            setReporting(null);
            // En Citas el chat se ha borrado: no hay nada que seguir viendo aquí.
            if (runtime.rules(mode).onPart) return leave();
            setReported(true);
            // En un grupo se bloquea a su autor, no al grupo.
            if (alsoBlocked && !group) setBlocked(true);
          }}
        />
      ) : null}
      <AttachSheet
        visible={attaching}
        onClose={() => setAttaching(false)}
        onPick={(pick, viewOnce) => void sendFile(pick, viewOnce)}
        onContact={() =>
          router.push({ pathname: '/mensajes/nuevo', params: { modo: mode, compartirCon: peerId } })
        }
        onPoll={() => compose('poll')}
        onEvent={() => compose('event')}
        shortcuts={shortcuts}
      />
      {composing === 'poll' ? (
        <PollSheet
          onClose={() => setComposing(null)}
          screened={(poll) => isScreened(runtime.rules(mode), { kind: 'poll', poll })}
          onSend={(poll) => void sendRich.run({ kind: 'poll', poll })}
          busy={sendRich.busy}
          error={sendError}
        />
      ) : null}
      {composing === 'event' ? (
        <EventSheet
          onClose={() => setComposing(null)}
          screened={(event) => isScreened(runtime.rules(mode), { kind: 'event', event })}
          onSend={(event) => void sendRich.run({ kind: 'event', event })}
          busy={sendRich.busy}
          error={sendError}
        />
      ) : null}
    </Screen>
  );
}

/** Chat (m-msg-chat, MSG-01): cifrado de extremo a extremo con Olm (doble trinquete). */
export default function Chat() {
  const { t } = useTranslation();
  const { peerId, mode } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  if (peerId && runtime)
    return (
      <HiddenGate runtime={runtime} peerId={peerId} mode={mode}>
        <ChatScreen runtime={runtime} peerId={peerId} mode={mode} />
      </HiddenGate>
    );
  // Un enlace sin contacto válido (o a medio escribir) no es un chat.
  if (!peerId)
    return (
      <Screen
        missing
        header={<ScreenHeader title={t('messages.title')} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  return <MessagingFallback title={t('messages.title')} />;
}
