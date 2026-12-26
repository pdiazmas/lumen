import { Avatar, Badge, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { memo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { hiddenKind } from '@/messaging/hiddenKind';
import { useMessaging } from '@/messaging/state';
import type { ChatRow } from '@/messaging/store';
import { dayOf } from '@/shell/days';
import { useFormatDate } from '@/shell/useFormatDate';
import { useToday } from '@/shell/useToday';
import { useBodyText } from './bodyText';
import { UNKNOWN_NAME } from './RichContent';

/** Cómo se llama el chat en la bandeja. */
export function chatTitle({ title, isGroup, gone }: ChatRow, t: TFunction): string {
  if (gone) return t('messages.accountGone');
  // Solo un grupo puede no tener nombre: una persona siempre tiene al menos su @usuario.
  return title || (isGroup ? t('messages.unnamedGroup') : UNKNOWN_NAME);
}

/**
 * Fila de la bandeja y de las solicitudes: nombre, vista previa y hora o mensajes sin leer. Con cientos
 * de chats solo se pinta la que cambia.
 */
export const ConversationRow = memo(function ConversationRow({
  conversation,
  last,
  draft,
  person,
}: {
  conversation: ChatRow;
  last: boolean;
  /** Lo que se dejó a medio escribir: se enseña en lugar del último mensaje. */
  draft?: string;
  /** Cómo se enseña a la persona donde no es con su nombre y avatar de LUMEN (Citas). */
  person?: { name: string; avatar: ReactNode };
}) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const today = useToday();
  const { last: message, unread, pending, author } = conversation;
  const name = person?.name ?? chatTitle(conversation, t);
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
      ? `${t(pending === 'failed' ? 'messages.notSent' : 'messages.pending')} · ${said}`
      : said;
  // Hoy, la hora; de ayer hacia atrás, el día: una hora suelta de otro día confunde.
  const day = dayOf(message.sentAt, today);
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
          {person?.avatar ?? <Avatar name={name} story={unread > 0} />}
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
});
