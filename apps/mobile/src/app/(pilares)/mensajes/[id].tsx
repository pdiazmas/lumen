import type { ModeKey } from '@lumen/contracts';
import {
  Button,
  ChatBubble,
  E2eNotice,
  IconButton,
  SecurityAlert,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { useChatParams } from '@/features/messaging/useChatParams';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

interface ChatProps {
  runtime: MessagingRuntime;
  peerId: string;
  mode: ModeKey;
}

function Composer({ runtime, peerId, mode }: ChatProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const send = useAction(async () => {
    await runtime.send(peerId, mode, text.trim());
    setText('');
  });
  const blocked = runtime.identityChanges.has(peerId);
  return (
    <View style={{ gap: space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('messages.compose')}
            value={text}
            onChangeText={setText}
            multiline
            editable={!blocked}
          />
        </View>
        <IconButton
          icon="enviar"
          label={t('messages.send')}
          filled
          onPress={text.trim() && !blocked && !send.busy ? () => void send.run() : undefined}
        />
      </View>
      {send.error ? <Text tone="danger">{t('messages.sendFailed')}</Text> : null}
    </View>
  );
}

function Thread({ runtime, peerId, mode }: ChatProps) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const name = usePeerName(runtime, peerId);
  const read = useCallback((r: MessagingRuntime) => r.thread(mode, peerId), [mode, peerId]);
  const messages = useMessagingData(read) ?? [];
  const unread = messages.some((m) => !m.read);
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
      {messages.map((m) => (
        <ChatBubble key={m.id} text={m.text} time={time(m.sentAt)} mine={m.mine} />
      ))}
    </View>
  );
}

function ChatScreen({ runtime, peerId, mode }: ChatProps) {
  const { t } = useTranslation();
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
      footer={<Composer runtime={runtime} peerId={peerId} mode={mode} />}
    >
      <Thread runtime={runtime} peerId={peerId} mode={mode} />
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
