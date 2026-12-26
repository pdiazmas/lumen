import { IdSchema, type ModeKey, type PublicProfile } from '@lumen/contracts';
import { Avatar, Button, StatusText, ListItem, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useStartCall } from '@/features/calls/useStartCall';
import { useChatParams } from '@/features/messaging/useChatParams';
import { PeoplePicker, type Picked } from '@/features/messaging/PeoplePicker';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { usePeerName } from '@/features/messaging/usePeerName';
import { canSend } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { forwardLimit, isViewOnce } from '@/messaging/store';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

const validId = (value: string | undefined) => {
  const parsed = IdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

const RECENT_CHATS = 10;

/** Los últimos chats del modo, también los grupos: se reenvía sin tener que buscar a nadie. */
function RecentChats({
  mode,
  exclude,
  onChoose,
}: {
  mode: ModeKey;
  exclude: string[];
  onChoose: (chat: Picked) => void;
}) {
  const { t } = useTranslation();
  const read = useCallback(
    async (r: MessagingRuntime) => {
      const chats = await Promise.all(
        (await r.conversations(mode)).slice(0, RECENT_CHATS).map(async ({ peerId }) => {
          const group = await r.group(peerId);
          if (group && !canSend(group, r.accountId)) return null;
          const name = await r.displayName(peerId).catch(() => null);
          return name === null ? null : { id: peerId, name: name || t('messages.unnamedGroup') };
        }),
      );
      return chats.filter((chat) => chat !== null);
    },
    [mode, t],
  );
  const chats = (useMessagingData(read) ?? []).filter((c) => !exclude.includes(c.id));
  if (!chats.length) return null;
  return (
    <ListSection title={t('messages.recentChats')}>
      <View>
        {chats.map((chat, i) => (
          <ListItem
            key={chat.id}
            leading={<Avatar name={chat.name} />}
            title={chat.name}
            last={i === chats.length - 1}
            onPress={() => onChoose(chat)}
          />
        ))}
      </View>
    </ListSection>
  );
}

/**
 * Reenviar (MSG-10, MSG-41): a 5 chats como máximo, o a uno solo si ya se ha reenviado muchas
 * veces.
 */
function Forward({ runtime, message }: { runtime: MessagingRuntime; message: StoredMessage }) {
  const { t } = useTranslation();
  const [people, setPeople] = useState<Picked[]>([]);
  // A quien ya le ha llegado no se le repite si se vuelve a intentar.
  const sentTo = useRef(new Set<string>());
  const limit = forwardLimit(message);
  const send = useAction(async () => {
    for (const { id } of people) {
      if (sentTo.current.has(id)) continue;
      await runtime.forward(message, id);
      sentTo.current.add(id);
    }
    router.back();
  });
  return (
    <Screen
      header={<ScreenHeader title={t('messages.forwardTo')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={send.error ? t('messages.sendFailed') : null} />
          <Button
            label={t('messages.forwardSend')}
            block
            loading={send.busy}
            disabled={!people.length}
            onPress={() => void send.run()}
          />
        </View>
      }
    >
      <Text tone="inkMuted">{t('messages.forwardLimit', { count: limit })}</Text>
      <PeoplePicker people={people} onChange={setPeople} max={limit} />
      {people.length < limit ? (
        <RecentChats
          mode={message.mode}
          exclude={people.map((p) => p.id)}
          onChoose={(chat) => setPeople([...people, chat])}
        />
      ) : null}
    </Screen>
  );
}

/** Para qué se busca a alguien: abrir un chat o compartir su contacto (MSG-36). */
function usePurpose() {
  const { mode } = useChatParams();
  const params = useLocalSearchParams<{ compartirCon?: string; llamar?: string }>();
  const runtime = useMessaging((s) => s.runtime);
  const { start, available } = useStartCall();
  const shareWith = validId(params.compartirCon);
  const openChat = (id: string) =>
    router.replace({ pathname: '/mensajes/[id]', params: { id, modo: mode } });

  if (runtime && shareWith) {
    return {
      mode,
      shareWith,
      title: 'messages.shareContact',
      choose: async ({ accountId, username, displayName }: PublicProfile) => {
        await runtime.send(shareWith, mode, {
          kind: 'contact',
          contact: { accountId, username, displayName },
        });
        router.back();
      },
    };
  }
  if (available && params.llamar) {
    return {
      mode,
      title: 'calls.newCall',
      choose: async (p: PublicProfile) => {
        start(p.accountId, mode, params.llamar === 'video', { replace: true });
      },
    };
  }
  return {
    mode,
    title: 'messages.newChat',
    choose: async (p: PublicProfile) => openChat(p.accountId),
  };
}

/** Antes de mandar un contacto se dice a quién va (SEG-09). */
function ShareTarget({ peerId }: { peerId: string }) {
  const { t } = useTranslation();
  const name = usePeerName(peerId);
  return name ? <Text tone="inkMuted">{t('messages.shareWith', { name })}</Text> : null;
}

function Search() {
  const { t } = useTranslation();
  const purpose = usePurpose();
  const choose = useAction(purpose.choose);
  // Donde se habla solo con un match no hay grupos.
  const groups = useMessaging((s) => !s.runtime?.rules(purpose.mode).allows);

  return (
    <Screen header={<ScreenHeader title={t(purpose.title)} leading={<BackButton />} />}>
      {purpose.title === 'messages.newChat' && groups ? (
        <ListItem
          icon="anadir"
          title={t('messages.newGroup')}
          chevron
          last
          onPress={() =>
            router.push({ pathname: '/mensajes/grupo/nuevo', params: { modo: purpose.mode } })
          }
        />
      ) : null}
      {purpose.shareWith ? <ShareTarget peerId={purpose.shareWith} /> : null}
      <PeopleSearch onChoose={(p) => !choose.busy && void choose.run(p)} autoFocus />
      <StatusText message={choose.error ? t('messages.sendFailed') : null} />
    </Screen>
  );
}

/** Nuevo mensaje (m-msg-nuevo-chat, MSG-01): buscar a alguien en LUMEN y abrir el chat. */
export default function NuevoChat() {
  const forwardId = validId(useLocalSearchParams<{ reenviar?: string }>().reenviar);
  const runtime = useMessaging((s) => s.runtime);
  const read = useCallback(
    (r: MessagingRuntime) => (forwardId ? r.message(forwardId) : Promise.resolve(null)),
    [forwardId],
  );
  const message = useMessagingData(read);
  if (runtime && message && !isViewOnce(message))
    return <Forward runtime={runtime} message={message} />;
  return forwardId ? null : <Search />;
}
