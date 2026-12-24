import { Avatar, Badge, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { Conversation } from '@/messaging/store';
import { dayOf } from '@/shell/days';
import { useFormatDate } from '@/shell/useFormatDate';
import { useBodyText } from './bodyText';
import { usePeerName } from './usePeerName';

/** Fila de la bandeja y de las solicitudes: nombre, vista previa y hora o mensajes sin leer. */
export function ConversationRow({
  conversation,
  last,
  query = '',
  person,
}: {
  conversation: Conversation;
  last: boolean;
  /** Buscador de la bandeja: la fila solo sale si el nombre o el último mensaje lo contienen. */
  query?: string;
  /** Cómo se enseña a la persona donde no es con su nombre y avatar de LUMEN (Citas). */
  person?: { name: string; avatar: ReactNode };
}) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const peerName = usePeerName(conversation.peerId);
  const name = person?.name ?? peerName;
  const { last: message, unread } = conversation;
  const preview = useBodyText()(message.body);
  // Hoy, la hora; de ayer hacia atrás, el día: una hora suelta de otro día confunde.
  const day = dayOf(message.sentAt, new Date());
  const when =
    day === 'today'
      ? time(message.sentAt)
      : day === 'yesterday'
        ? t('center.yesterday')
        : date(message.sentAt);
  const wanted = query.trim().toLowerCase();
  if (wanted && !`${name} ${preview}`.toLowerCase().includes(wanted)) return null;
  return (
    <ListItem
      leading={
        // El nombre ya lo dice el título: el avatar no lo repite al lector de pantalla.
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {person?.avatar ?? <Avatar name={name} story={unread > 0} />}
        </View>
      }
      title={name}
      subtitle={message.mine ? t('messages.you', { text: preview }) : preview}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: space[1] }}>
          <Text variant="bodySm" tone="inkMuted">
            {when}
          </Text>
          {unread > 0 ? <Badge label={String(unread)} /> : null}
        </View>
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
