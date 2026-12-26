import { IdSchema } from '@lumen/contracts';
import { Button, StatusText, ListItem, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { MatchesEmpty } from '@/features/messaging/MatchesEmpty';
import { MessageRoute } from '@/features/messaging/MessageRoute';
import { useStartCall } from '@/features/calls/useStartCall';
import { useChatParams } from '@/features/messaging/useChatParams';
import { PeoplePicker, type Picked } from '@/features/messaging/PeoplePicker';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { RecentChats } from '@/features/messaging/RecentChats';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { NotSentError, sendErrorKey } from '@/messaging/sendFailure';
import { forwardLimit, isViewOnce } from '@/messaging/store';
import { useMessaging } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

const validId = (value: string | undefined) => {
  const parsed = IdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/**
 * Reenviar (MSG-10, MSG-41): a 5 chats como máximo, o a uno solo si ya se ha reenviado muchas
 * veces.
 */
function Forward({ runtime, message }: { runtime: MessagingRuntime; message: StoredMessage }) {
  const { t } = useTranslation();
  const [people, setPeople] = useState<Picked[]>([]);
  // A quien ya le ha llegado, o lo tiene en su chat como «No enviado», no se le repite.
  const done = useRef(new Set<string>());
  const [failure, setFailure] = useState<string | null>(null);
  const limit = forwardLimit(message);
  const send = useAction(async () => {
    setFailure(null);
    const failures: string[] = [];
    for (const { id, name } of people) {
      if (done.current.has(id)) continue;
      try {
        await runtime.forward(message, id);
        done.current.add(id);
      } catch (error) {
        if (error instanceof NotSentError) done.current.add(id);
        failures.push(`${name}: ${t(sendErrorKey(error), { name })}`);
      }
    }
    if (failures.length) setFailure(failures.join('\n'));
    else router.back();
  });
  // Lo de un modo se reenvía en ese modo: donde hace falta un match, a nadie más.
  const matchOnly = !!runtime.rules(message.mode).allows;
  return (
    <Screen
      header={<ScreenHeader title={t('messages.forwardTo')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={failure} />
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
      <PeoplePicker people={people} onChange={setPeople} max={limit} search={!matchOnly} />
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
      choose: async (id: string) => {
        const { accountId, username, displayName } = await runtime.profile(id);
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
      choose: async (id: string) => {
        start(id, mode, params.llamar === 'video', { replace: true });
      },
    };
  }
  return {
    mode,
    title: 'messages.newChat',
    choose: async (id: string) => openChat(id),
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
  const pick = (id: string) => !choose.busy && void choose.run(id);
  // Donde se habla solo con un match no hay grupos ni se escribe a quien no lo es.
  const anyone = useMessaging((s) => !s.runtime?.rules(purpose.mode).allows);

  return (
    <Screen header={<ScreenHeader title={t(purpose.title)} leading={<BackButton />} />}>
      {purpose.title === 'messages.newChat' && anyone ? (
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
      {anyone || purpose.shareWith ? (
        <PeopleSearch onChoose={(p) => pick(p.accountId)} autoFocus />
      ) : null}
      <RecentChats
        mode={purpose.mode}
        peopleOnly={!!purpose.shareWith}
        empty={anyone || purpose.shareWith ? null : <MatchesEmpty />}
        onChoose={(chat) => pick(chat.id)}
      />
      <StatusText message={choose.error ? t('messages.sendFailed') : null} />
    </Screen>
  );
}

const forwardable = (m: StoredMessage): m is StoredMessage => !isViewOnce(m);

/** Nuevo mensaje (m-msg-nuevo-chat, MSG-01): buscar a alguien en LUMEN y abrir el chat, o reenviar. */
export default function NuevoChat() {
  const { t } = useTranslation();
  const { reenviar } = useLocalSearchParams<{ reenviar?: string }>();
  if (!reenviar) return <Search />;
  return (
    <MessageRoute title={t('messages.forwardTo')} param="reenviar" accepts={forwardable}>
      {(runtime, message) => <Forward runtime={runtime} message={message} />}
    </MessageRoute>
  );
}
