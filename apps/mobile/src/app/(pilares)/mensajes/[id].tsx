import type { AnalyticsArea, ModeKey } from '@lumen/contracts';
import {
  Button,
  ChatBubble,
  E2eNotice,
  IconButton,
  SecurityAlert,
  Sheet,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { track } from '@/analytics/track';
import { useAction } from '@/api/useAction';
import { AttachSheet } from '@/features/messaging/AttachSheet';
import { EventSheet, PollSheet } from '@/features/messaging/ComposeSheets';
import { formatBytes, useBodyText } from '@/features/messaging/bodyText';
import { MessageActions } from '@/features/messaging/MessageActions';
import { MessageContent } from '@/features/messaging/MessageContent';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { ReportSheet } from '@/features/messaging/ReportSheet';
import { RequestCard } from '@/features/messaging/RequestCard';
import { useNames } from '@/features/messaging/RichContent';
import { useChatParams } from '@/features/messaging/useChatParams';
import { takeChatDraft } from '@/shell/chatDraft';
import { useChatShortcuts } from '@/features/messaging/useChatShortcuts';
import { usePeerName } from '@/features/messaging/usePeerName';
import { VoiceRecorder } from '@/features/messaging/VoiceRecorder';
import { canSend } from '@/messaging/groups';
import { FileTooLargeError } from '@/messaging/media';
import { isOffensive } from '@/messaging/offensive';
import type { MessagingRuntime, OutgoingFile } from '@/messaging/runtime';
import { sendErrorKey } from '@/messaging/sendError';
import {
  useIdentityChanged,
  useMessaging,
  useMessagingData,
  usePeerNotice,
} from '@/messaging/state';
import type { GroupRecord, StoredMessage } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { CallButtons } from '@/features/calls/CallButtons';

const MODE_AREA: Record<ModeKey, AnalyticsArea> = {
  social: 'social',
  dating: 'citas',
  work: 'trabajo',
};

interface ChatProps {
  runtime: MessagingRuntime;
  peerId: string;
  mode: ModeKey;
}

/** Qué está haciendo el campo de texto: escribir, responder a un mensaje o editar uno propio. */
type Draft =
  | { kind: 'new' }
  | { kind: 'reply'; target: StoredMessage }
  | { kind: 'edit'; target: StoredMessage };

interface ComposerProps extends ChatProps {
  draft: Draft;
  onDraftDone: () => void;
  onAttach: () => void;
  sendFile: (pick: () => Promise<OutgoingFile | null>, viewOnce?: boolean) => Promise<void>;
  error: string | null;
}

function Composer({
  runtime,
  peerId,
  mode,
  draft,
  onDraftDone,
  onAttach,
  sendFile,
  error,
}: ComposerProps) {
  const { t } = useTranslation();
  const bodyText = useBodyText();
  const name = usePeerName(peerId);
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  // iOS no encoge un campo de varias líneas al vaciarlo: tras enviar se monta de nuevo, con el foco.
  const [sent, setSent] = useState(0);
  useEffect(() => {
    setText(
      draft.kind === 'edit' && draft.target.body.kind === 'text' ? draft.target.body.text : '',
    );
  }, [draft]);
  // Otra pantalla puede dejar un texto preparado (el plan de una cita): se pone, sin enviarlo.
  useFocusEffect(
    useCallback(() => {
      const offered = takeChatDraft(peerId);
      if (offered) setText(offered);
    }, [peerId]),
  );

  const [warned, setWarned] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const send = useAction(async (anyway: boolean = false) => {
    setSendError(null);
    const value = text.trim();
    if (!anyway && runtime.rules(mode).screenOffensive && isOffensive(value)) {
      setWarned(true);
      return;
    }
    setWarned(false);
    try {
      if (draft.kind === 'edit') await runtime.edit(draft.target, value);
      else
        await runtime.sendText(
          peerId,
          mode,
          value,
          draft.kind === 'reply' ? draft.target.id : undefined,
        );
    } catch (error) {
      // El texto se queda en el campo y se dice por qué no ha salido.
      setSendError(t(sendErrorKey(error), { name }));
      return;
    }
    setText('');
    setSent((n) => n + 1);
    onDraftDone();
  });
  const blocked = useIdentityChanged(peerId);
  const unreadable = usePeerNotice('unreadableFrom', peerId);
  const newDevice = usePeerNotice('newDeviceOf', peerId);

  if (recording) {
    return (
      <VoiceRecorder
        onCancel={() => setRecording(false)}
        onSend={(file) => {
          setRecording(false);
          void sendFile(async () => file);
        }}
      />
    );
  }
  return (
    <View style={{ gap: space[2] }}>
      {draft.kind !== 'new' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <View style={{ flex: 1 }}>
            <Text variant="caption" tone="inkMuted">
              {draft.kind === 'edit'
                ? t('messages.editing')
                : draft.target.mine
                  ? t('messages.replyingToYou')
                  : t('messages.replyingTo', { name })}
            </Text>
            <Text variant="bodySm" numberOfLines={1}>
              {bodyText(draft.target.body)}
            </Text>
          </View>
          <IconButton icon="cerrar" label={t('messages.cancel')} onPress={onDraftDone} />
        </View>
      ) : null}
      {newDevice ? (
        // No bloquea nada: avisa de que hay un dispositivo más leyendo esta conversación (SEG-44).
        <SecurityAlert
          tone="warning"
          title={t('messages.newDevice', { name })}
          text={t('messages.newDeviceText')}
          actions={
            <Button
              label={t('messages.understood')}
              small
              onPress={() => void runtime.dismissNotice('newDeviceOf', peerId)}
            />
          }
        />
      ) : null}
      {unreadable ? (
        // El mensaje se ha perdido en este móvil: se dice, para que la otra persona lo reenvíe.
        <SecurityAlert
          tone="warning"
          title={t('messages.unreadable', { name })}
          text={t('messages.unreadableText')}
          actions={
            <Button
              label={t('messages.understood')}
              small
              onPress={() => void runtime.dismissNotice('unreadableFrom', peerId)}
            />
          }
        />
      ) : null}
      {blocked ? (
        // Justo encima del campo que bloquea: se ve sin subir al principio de la conversación.
        <SecurityAlert
          tone="warning"
          title={t('messages.identityChanged', { name })}
          text={t('messages.identityChangedText')}
          actions={
            <Button
              label={t('messages.accept')}
              small
              onPress={() => {
                // Aceptada la identidad, el «no se ha enviado» de antes ya no viene a cuento.
                setSendError(null);
                void runtime.acceptIdentity(peerId);
              }}
            />
          }
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
        {draft.kind === 'edit' ? null : (
          <IconButton
            icon="anadir"
            label={t('messages.attach')}
            disabled={blocked}
            onPress={onAttach}
          />
        )}
        <View style={{ flex: 1 }}>
          <TextField
            key={sent}
            autoFocus={sent > 0}
            pill
            label={t('messages.compose')}
            value={text}
            onChangeText={setText}
            multiline
            editable={!blocked}
          />
        </View>
        {text.trim() || draft.kind === 'edit' ? (
          <IconButton
            icon="enviar"
            label={t('messages.send')}
            filled
            // Mientras sale, el botón se ve apagado: con mala red el envío puede tardar.
            disabled={send.busy}
            onPress={text.trim() && !blocked ? () => void send.run(false) : undefined}
          />
        ) : (
          <IconButton
            icon="microfono"
            label={t('messages.record')}
            filled
            disabled={blocked}
            onPress={() => setRecording(true)}
          />
        )}
      </View>
      {warned ? (
        <SecurityAlert
          title={t('messages.offensiveTitle')}
          text={t('messages.offensiveText')}
          actions={
            <>
              <Button
                label={t('messages.offensiveEdit')}
                variant="solid"
                small
                onPress={() => setWarned(false)}
              />
              <Button
                label={t('messages.offensiveSend')}
                variant="secondary"
                small
                onPress={() => void send.run(true)}
              />
            </>
          }
        />
      ) : null}
      {sendError ? <Text tone="danger">{sendError}</Text> : null}
      {error ? <Text tone="danger">{error}</Text> : null}
    </View>
  );
}

interface ThreadProps extends ChatProps {
  group: GroupRecord | null;
  onActions: (m: StoredMessage) => void;
}

/** En un grupo, encima de cada mensaje ajeno: «Aina · Organiza». */
function useAuthors(group: GroupRecord | null, messages: StoredMessage[]) {
  const senders = group ? [...new Set(messages.filter((m) => !m.mine).map((m) => m.senderId))] : [];
  const names = useNames(senders);
  return (m: StoredMessage) => {
    const i = senders.indexOf(m.senderId);
    if (!group || m.mine || i < 0) return undefined;
    return [names[i], group.labels[m.senderId]].filter(Boolean).join(' · ');
  };
}

function Thread({ runtime, peerId, mode, group, onActions }: ThreadProps) {
  const { t } = useTranslation();
  const read = useCallback((r: MessagingRuntime) => r.thread(mode, peerId), [mode, peerId]);
  const messages = useMessagingData(read);
  const readPending = useCallback((r: MessagingRuntime) => r.pendingIn(peerId), [peerId]);
  const pending = useMessagingData(readPending);
  const [failed, setFailed] = useState<string | null>(null);
  const byId = useMemo(() => new Map((messages ?? []).map((m) => [m.id, m])), [messages]);
  const authorOf = useAuthors(group, messages ?? []);
  const unread = messages?.some((m) => !m.read);
  useEffect(() => {
    if (unread) void runtime.markRead(mode, peerId);
  }, [runtime, mode, peerId, unread]);

  return (
    <View style={{ gap: space[2] }}>
      <E2eNotice label={t(mode === 'dating' ? 'messages.e2eDating' : 'messages.e2e')} />
      {(messages ?? []).map((m) => (
        <MessageContent
          key={m.id}
          runtime={runtime}
          message={m}
          author={authorOf(m)}
          quoted={m.replyTo ? byId.get(m.replyTo) : undefined}
          onLongPress={() => onActions(m)}
        />
      ))}
      {(pending ?? []).map(({ content, failed }) =>
        content.kind === 'text' ? (
          // Escrito sin conexión: sale solo al volver. Si el servidor lo rechazó, se toca para decidir.
          <ChatBubble
            key={content.id}
            mine
            text={content.text}
            time={t(failed ? 'messages.pendingFailed' : 'messages.pending')}
            speaker={t('messages.youName')}
            actionsLabel={t('messages.moreActions')}
            onLongPress={failed ? () => setFailed(content.id) : undefined}
          />
        ) : null,
      )}
      {failed ? (
        <Sheet visible title={t('messages.pendingFailedTitle')} onClose={() => setFailed(null)}>
          <View style={{ gap: space[3] }}>
            <Text tone="inkMuted">{t('messages.pendingFailedText')}</Text>
            <Button
              label={t('messages.pendingRetry')}
              variant="solid"
              block
              onPress={() => {
                setFailed(null);
                void runtime.retryPending(failed);
              }}
            />
            <Button
              label={t('messages.pendingDiscard')}
              variant="ghost"
              block
              onPress={() => {
                setFailed(null);
                void runtime.discardPending(failed);
              }}
            />
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

function ChatScreen({ runtime, peerId, mode }: ChatProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft>({ kind: 'new' });
  const [actionsFor, setActionsFor] = useState<StoredMessage | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [composing, setComposing] = useState<'poll' | 'event' | null>(null);
  const peerName = usePeerName(peerId);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<StoredMessage | null>(null);
  const [reported, setReported] = useState(false);
  useEffect(() => track('mensajes.chat-abierto', MODE_AREA[mode]), [peerId, mode]);
  const readGroup = useCallback((r: MessagingRuntime) => r.group(peerId), [peerId]);
  const group = useMessagingData(readGroup);
  const readChat = useCallback((r: MessagingRuntime) => r.chat(peerId), [peerId]);
  const chat = useMessagingData(readChat);
  const shortcuts = useChatShortcuts(peerId, group === null, mode);
  const sendRich = (body: Parameters<MessagingRuntime['send']>[2]) => {
    setComposing(null);
    runtime
      .send(peerId, mode, body)
      .catch((error) => setFileError(t(sendErrorKey(error), { name: peerName })));
  };

  const sendFile = async (pick: () => Promise<OutgoingFile | null>, viewOnce = false) => {
    setFileError(null);
    try {
      const file = await pick();
      if (file) await runtime.sendFile(peerId, mode, file, { viewOnce });
    } catch (error) {
      setFileError(
        error instanceof FileTooLargeError
          ? t('messages.tooLarge', { size: formatBytes(error.maxBytes) })
          : t(sendErrorKey(error), { name: peerName }),
      );
    }
  };

  return (
    <Screen
      followEnd
      header={
        <ScreenHeader
          title={peerName}
          leading={<BackButton />}
          actions={
            <>
              <CallButtons peerId={peerId} mode={mode} />
              {group ? (
                <IconButton
                  icon="ajustes"
                  label={t('messages.groupInfo')}
                  onPress={() =>
                    router.push({ pathname: '/mensajes/grupo/[id]', params: { id: peerId } })
                  }
                />
              ) : (
                <IconButton
                  icon="ajustes"
                  label={t('messages.contactInfo')}
                  onPress={() =>
                    router.push({
                      pathname: '/mensajes/contacto/[id]',
                      params: { id: peerId, modo: mode },
                    })
                  }
                />
              )}
            </>
          }
        />
      }
      footer={
        chat && !chat.accepted ? (
          <RequestCard runtime={runtime} peerId={peerId} mode={mode} />
        ) : group && !canSend(group, runtime.accountId) ? (
          <Text tone="inkMuted" align="center">
            {group.left ? t('messages.youLeft') : t('messages.onlyAdminsCanSend')}
          </Text>
        ) : (
          <Composer
            runtime={runtime}
            peerId={peerId}
            mode={mode}
            draft={draft}
            onDraftDone={() => setDraft({ kind: 'new' })}
            onAttach={() => setAttaching(true)}
            sendFile={sendFile}
            error={fileError}
          />
        )
      }
    >
      {reported ? (
        <Text tone="inkMuted" align="center">
          {t('messages.reportDone')}
        </Text>
      ) : null}
      <Thread
        runtime={runtime}
        peerId={peerId}
        mode={mode}
        group={group}
        onActions={setActionsFor}
      />
      <MessageActions
        runtime={runtime}
        message={actionsFor}
        onClose={() => setActionsFor(null)}
        onReply={(target) => setDraft({ kind: 'reply', target })}
        onEdit={(target) => setDraft({ kind: 'edit', target })}
        onForward={(target) =>
          router.push({ pathname: '/mensajes/nuevo', params: { modo: mode, reenviar: target.id } })
        }
        onReport={setReporting}
      />
      {reporting ? (
        <ReportSheet
          runtime={runtime}
          message={reporting}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            setReported(true);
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
        onPoll={() => setComposing('poll')}
        onEvent={() => setComposing('event')}
        shortcuts={shortcuts}
      />
      {composing === 'poll' ? (
        <PollSheet
          onClose={() => setComposing(null)}
          onSend={(poll) => sendRich({ kind: 'poll', poll })}
        />
      ) : null}
      {composing === 'event' ? (
        <EventSheet
          onClose={() => setComposing(null)}
          onSend={(event) => sendRich({ kind: 'event', event })}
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
  if (peerId && runtime) return <ChatScreen runtime={runtime} peerId={peerId} mode={mode} />;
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
