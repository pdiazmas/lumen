import { IdSchema, type PublicProfile } from '@lumen/contracts';
import { Button, ListItem, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useStartCall } from '@/features/calls/useStartCall';
import { useChatParams } from '@/features/messaging/useChatParams';
import { PeoplePicker } from '@/features/messaging/PeoplePicker';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import type { MessagingRuntime } from '@/messaging/runtime';
import { forwardLimit, isViewOnce } from '@/messaging/store';
import { useMessaging, useMessagingData } from '@/messaging/state';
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
  const [people, setPeople] = useState<PublicProfile[]>([]);
  const limit = forwardLimit(message);
  const send = useAction(async () => {
    for (const p of people) await runtime.forward(message, p.accountId);
    router.back();
  });
  return (
    <Screen
      header={<ScreenHeader title={t('messages.forwardTo')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {send.error ? <Text tone="danger">{t('messages.sendFailed')}</Text> : null}
          <Button
            label={t('messages.forwardSend')}
            block
            onPress={people.length && !send.busy ? () => void send.run() : undefined}
          />
        </View>
      }
    >
      <Text tone="inkMuted">{t('messages.forwardLimit', { count: limit })}</Text>
      <PeoplePicker people={people} onChange={setPeople} max={limit} autoFocus />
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

function Search() {
  const { t } = useTranslation();
  const purpose = usePurpose();
  const choose = useAction(purpose.choose);

  return (
    <Screen header={<ScreenHeader title={t(purpose.title)} leading={<BackButton />} />}>
      {purpose.title === 'messages.newChat' ? (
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
      <PeopleSearch onChoose={(p) => !choose.busy && void choose.run(p)} autoFocus />
      {choose.error ? <Text tone="danger">{t('messages.sendFailed')}</Text> : null}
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
