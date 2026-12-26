import { Avatar, Badge, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { MessagingRuntime } from '@/messaging/runtime';
import { hiddenKind } from '@/messaging/hiddenKind';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { Conversation } from '@/messaging/store';
import { dayOf } from '@/shell/days';
import { useFormatDate } from '@/shell/useFormatDate';
import { useBodyText } from './bodyText';
import { usePeerName } from './usePeerName';

/** En un grupo, quién escribió lo último; en un chat de dos ya lo dice el nombre. */
function useGroupAuthor({ peerId, last }: Conversation): string | null {
  const senderId = last.mine || last.body.kind === 'system' ? null : last.senderId;
  const read = useCallback(
    async (r: MessagingRuntime) =>
      senderId && (await r.group(peerId)) ? r.displayName(senderId) : null,
    [peerId, senderId],
  );
  return useMessagingData(read);
}

/** Fila de la bandeja y de las solicitudes: nombre, vista previa y hora o mensajes sin leer. */
export function ConversationRow({
  conversation,
  last,
  draft,
}: {
  conversation: Conversation;
  last: boolean;
  /** Lo que se dejó a medio escribir: se enseña en lugar del último mensaje. */
  draft?: string;
}) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const name = usePeerName(conversation.peerId);
  const author = useGroupAuthor(conversation);
  const { last: message, unread, pending } = conversation;
  const rules = useMessaging((s) => s.runtime)?.rules(message.mode);
  const bodyText = useBodyText();
  const text =
    rules && hiddenKind(rules, message) === 'offensive'
      ? t('messages.hiddenOffensive')
      : bodyText(message.body);
  const said =
    message.mine && message.body.kind !== 'system'
      ? t('messages.you', { text })
      : author
        ? `${author}: ${text}`
        : text;
  const preview = draft
    ? t('messages.draftPreview', { text: draft })
    : pending
      ? `${t('messages.pending')} · ${said}`
      : said;
  // Hoy, la hora; de ayer hacia atrás, el día: una hora suelta de otro día confunde.
  const day = dayOf(message.sentAt, new Date());
  const when =
    day === 'today'
      ? time(message.sentAt)
      : day === 'yesterday'
        ? t('center.yesterday')
        : date(message.sentAt);
  return (
    <ListItem
      leading={
        // El nombre ya lo dice el título: el avatar no lo repite al lector de pantalla.
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Avatar name={name} story={unread > 0} />
        </View>
      }
      title={name}
      subtitle={preview}
      accessibilityLabel={[
        name,
        unread > 0 ? t('messages.unreadCount', { count: unread }) : null,
        preview,
        when,
      ]
        .filter(Boolean)
        .join('. ')}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: space[1] }}>
          <Text variant="bodySm" tone="inkMuted">
            {when}
          </Text>
          {unread > 0 ? <Badge label={String(unread)} align="flex-end" /> : null}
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
