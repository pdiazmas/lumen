import { MODES, type ModeKey } from '@lumen/contracts';
import { Avatar, Chip, EmptyState, IconButton, ListItem, ModeSwitcher, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useBodyText } from '@/features/messaging/bodyText';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import type { Conversation } from '@/messaging/store';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

function ConversationRow({
  runtime,
  conversation,
  last,
}: {
  runtime: MessagingRuntime;
  conversation: Conversation;
  last: boolean;
}) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const name = usePeerName(runtime, conversation.peerId);
  const { last: message, unread } = conversation;
  const preview = useBodyText()(message.body);
  return (
    <ListItem
      leading={<Avatar name={name} story={unread > 0} />}
      title={name}
      subtitle={message.mine ? t('messages.you', { text: preview }) : preview}
      trailing={
        <Chip label={unread > 0 ? String(unread) : time(message.sentAt)} selected={unread > 0} />
      }
      last={last}
      onPress={() =>
        router.push({
          pathname: '/mensajes/[id]',
          params: { id: conversation.peerId, modo: conversation.mode },
        })
      }
    />
  );
}

function Inbox({ runtime, mode }: { runtime: MessagingRuntime; mode: ModeKey }) {
  const { t } = useTranslation();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const read = useCallback((r: MessagingRuntime) => r.conversations(mode), [mode]);
  const conversations = (useMessagingData(read) ?? []).filter((c) => !unreadOnly || c.unread > 0);
  return (
    <>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <Chip
          label={t('messages.all')}
          selected={!unreadOnly}
          onPress={() => setUnreadOnly(false)}
        />
        <Chip
          label={t('messages.unread')}
          selected={unreadOnly}
          onPress={() => setUnreadOnly(true)}
        />
      </View>
      {conversations.length ? (
        <View>
          {conversations.map((c, i) => (
            <ConversationRow
              key={c.peerId}
              runtime={runtime}
              conversation={c}
              last={i === conversations.length - 1}
            />
          ))}
        </View>
      ) : (
        <EmptyState icon="chat" title={t('messages.empty')} text={t('messages.emptyText')} />
      )}
    </>
  );
}

/** Mensajes (m-msg-chats, MSG-01): una bandeja por modo, que no se mezclan (NUC-10). */
export default function Mensajes() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ModeKey>('social');
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('messages.title')}
          big
          actions={
            <>
              <IconButton
                icon="llave"
                label={t('messages.backup')}
                onPress={() => router.push('/mensajes/copia')}
              />
              <IconButton
                icon="anadir"
                label={t('messages.newChat')}
                onPress={() => router.push({ pathname: '/mensajes/nuevo', params: { modo: mode } })}
              />
            </>
          }
        />
      }
    >
      <ModeSwitcher
        modes={MODES.map((key) => ({ key, label: t(`modes.${key}`) }))}
        active={mode}
        onChange={(key) => setMode(key as ModeKey)}
        note={t('messages.modeNote')}
      />
      <MessagingGate>{(runtime) => <Inbox runtime={runtime} mode={mode} />}</MessagingGate>
    </Screen>
  );
}
