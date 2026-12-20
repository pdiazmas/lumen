import type { ModeKey } from '@lumen/contracts';
import { Button, E2eNotice, IconButton, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { AttachSheet } from '@/features/messaging/AttachSheet';
import { formatBytes, useBodyText } from '@/features/messaging/bodyText';
import { MessageActions } from '@/features/messaging/MessageActions';
import { MessageContent } from '@/features/messaging/MessageContent';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { useChatParams } from '@/features/messaging/useChatParams';
import { usePeerName } from '@/features/messaging/usePeerName';
import { VoiceRecorder } from '@/features/messaging/VoiceRecorder';
import { FileTooLargeError } from '@/messaging/media';
import type { MessagingRuntime, OutgoingFile } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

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
  sendFile: (pick: () => Promise<OutgoingFile | null>) => Promise<void>;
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
  const name = usePeerName(runtime, peerId);
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    setText(
      draft.kind === 'edit' && draft.target.body.kind === 'text' ? draft.target.body.text : '',
    );
  }, [draft]);

  const send = useAction(async () => {
    const value = text.trim();
    if (draft.kind === 'edit') await runtime.edit(draft.target, value);
    else
      await runtime.sendText(
        peerId,
        mode,
        value,
        draft.kind === 'reply' ? draft.target.id : undefined,
      );
    setText('');
    onDraftDone();
  });
  const blocked = runtime.identityChanges.has(peerId);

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
                : t('messages.replyingTo', {
                    name: draft.target.mine ? t('messages.youName') : name,
                  })}
            </Text>
            <Text variant="bodySm" numberOfLines={1}>
              {bodyText(draft.target.body)}
            </Text>
          </View>
          <IconButton icon="cerrar" label={t('messages.cancel')} onPress={onDraftDone} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
        {draft.kind === 'edit' ? null : (
          <IconButton
            icon="anadir"
            label={t('messages.attach')}
            onPress={blocked ? undefined : onAttach}
          />
        )}
        <View style={{ flex: 1 }}>
          <TextField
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
            onPress={text.trim() && !blocked && !send.busy ? () => void send.run() : undefined}
          />
        ) : (
          <IconButton
            icon="microfono"
            label={t('messages.record')}
            filled
            onPress={blocked ? undefined : () => setRecording(true)}
          />
        )}
      </View>
      {send.error ? <Text tone="danger">{t('messages.sendFailed')}</Text> : null}
      {error ? <Text tone="danger">{error}</Text> : null}
    </View>
  );
}

interface ThreadProps extends ChatProps {
  onActions: (m: StoredMessage) => void;
}

function Thread({ runtime, peerId, mode, onActions }: ThreadProps) {
  const { t } = useTranslation();
  const name = usePeerName(runtime, peerId);
  const read = useCallback((r: MessagingRuntime) => r.thread(mode, peerId), [mode, peerId]);
  const messages = useMessagingData(read);
  const byId = useMemo(() => new Map((messages ?? []).map((m) => [m.id, m])), [messages]);
  const unread = messages?.some((m) => !m.read);
  useEffect(() => {
    if (unread) void runtime.markRead(mode, peerId);
  }, [runtime, mode, peerId, unread]);

  return (
    <View style={{ gap: space[2] }}>
      <E2eNotice label={t('messages.e2e')} />
      {runtime.identityChanges.has(peerId) ? (
        <SecurityAlert
          tone="warning"
          title={t('messages.identityChanged', { name })}
          text={t('messages.identityChangedText')}
          actions={
            <Button
              label={t('messages.accept')}
              small
              onPress={() => void runtime.acceptIdentity(peerId)}
            />
          }
        />
      ) : null}
      {(messages ?? []).map((m) => (
        <MessageContent
          key={m.id}
          runtime={runtime}
          message={m}
          quoted={m.replyTo ? byId.get(m.replyTo) : undefined}
          onLongPress={() => onActions(m)}
        />
      ))}
    </View>
  );
}

function ChatScreen({ runtime, peerId, mode }: ChatProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft>({ kind: 'new' });
  const [actionsFor, setActionsFor] = useState<StoredMessage | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const sendFile = async (pick: () => Promise<OutgoingFile | null>) => {
    setFileError(null);
    try {
      const file = await pick();
      if (file) await runtime.sendFile(peerId, mode, file);
    } catch (error) {
      setFileError(
        error instanceof FileTooLargeError
          ? t('messages.tooLarge', { size: formatBytes(error.maxBytes) })
          : t('messages.sendFailed'),
      );
    }
  };

  return (
    <Screen
      header={
        <ScreenHeader
          title={usePeerName(runtime, peerId)}
          leading={<BackButton />}
          actions={
            <IconButton
              icon="qr"
              label={t('messages.verify')}
              onPress={() =>
                router.push({ pathname: '/mensajes/verificar/[id]', params: { id: peerId } })
              }
            />
          }
        />
      }
      footer={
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
      }
    >
      <Thread runtime={runtime} peerId={peerId} mode={mode} onActions={setActionsFor} />
      <MessageActions
        runtime={runtime}
        message={actionsFor}
        onClose={() => setActionsFor(null)}
        onReply={(target) => setDraft({ kind: 'reply', target })}
        onEdit={(target) => setDraft({ kind: 'edit', target })}
        onForward={(target) =>
          router.push({ pathname: '/mensajes/nuevo', params: { modo: mode, reenviar: target.id } })
        }
      />
      <AttachSheet
        visible={attaching}
        onClose={() => setAttaching(false)}
        onPick={(pick) => void sendFile(pick)}
        onContact={() =>
          router.push({ pathname: '/mensajes/nuevo', params: { modo: mode, compartirCon: peerId } })
        }
      />
    </Screen>
  );
}

/** Chat (m-msg-chat, MSG-01): cifrado de extremo a extremo con el protocolo Signal. */
export default function Chat() {
  const { t } = useTranslation();
  const { peerId, mode } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  if (peerId && runtime) return <ChatScreen runtime={runtime} peerId={peerId} mode={mode} />;
  return <MessagingFallback title={t('messages.title')} />;
}
