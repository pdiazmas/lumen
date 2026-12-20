import { IdSchema, type PublicProfile } from '@lumen/contracts';
import { ListItem, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useChatParams } from '@/features/messaging/useChatParams';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

const validId = (value: string | undefined) => {
  const parsed = IdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** Para qué se busca a alguien: abrir un chat, reenviarle un mensaje o compartir su contacto (MSG-10, MSG-36). */
function usePurpose() {
  const { mode } = useChatParams();
  const params = useLocalSearchParams<{ reenviar?: string; compartirCon?: string }>();
  const runtime = useMessaging((s) => s.runtime);
  const forwardId = validId(params.reenviar);
  const shareWith = validId(params.compartirCon);
  const openChat = (id: string) =>
    router.replace({ pathname: '/mensajes/[id]', params: { id, modo: mode } });

  if (runtime && forwardId) {
    return {
      mode,
      title: 'messages.forwardTo',
      choose: async (p: PublicProfile) => {
        const message = await runtime.message(forwardId);
        if (message) await runtime.forward(message, p.accountId);
        openChat(p.accountId);
      },
    };
  }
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
  return {
    mode,
    title: 'messages.newChat',
    choose: async (p: PublicProfile) => openChat(p.accountId),
  };
}

/** Nuevo mensaje (m-msg-nuevo-chat, MSG-01): buscar a alguien en LUMEN y abrir el chat. */
export default function NuevoChat() {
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
