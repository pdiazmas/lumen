import { Avatar, Chip, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { Conversation } from '@/messaging/store';
import { useFormatDate } from '@/shell/useFormatDate';
import { useBodyText } from './bodyText';
import { usePeerName } from './usePeerName';

/** Fila de la bandeja y de las solicitudes: nombre, vista previa y hora o mensajes sin leer. */
export function ConversationRow({
  conversation,
  last,
}: {
  conversation: Conversation;
  last: boolean;
}) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const name = usePeerName(conversation.peerId);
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
