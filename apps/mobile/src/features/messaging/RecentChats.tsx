import type { ModeKey } from '@lumen/contracts';
import { Avatar, ListItem } from '@lumen/ui';
import { useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { canSend } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { ListSection } from '@/shell/ListSection';
import type { Picked } from './PeoplePicker';

const RECENT_CHATS = 10;

/** Los últimos chats del modo, también los grupos: se elige sin tener que buscar a nadie. */
export function RecentChats({
  mode,
  exclude = [],
  peopleOnly,
  empty = null,
  onChoose,
}: {
  mode: ModeKey;
  exclude?: string[];
  /** Sin grupos: para enviar el contacto de alguien. */
  peopleOnly?: boolean;
  /** Lo que se ve si no hay ningún chat. */
  empty?: ReactNode;
  onChoose: (chat: Picked) => void;
}) {
  const { t } = useTranslation();
  const read = useCallback(
    async (r: MessagingRuntime) => {
      const chats = await Promise.all(
        (await r.conversations(mode)).slice(0, RECENT_CHATS).map(async ({ peerId }) => {
          const group = await r.group(peerId);
          if (group && (peopleOnly || !canSend(group, r.accountId))) return null;
          const name = await r.displayName(peerId).catch(() => null);
          return name === null ? null : { id: peerId, name: name || t('messages.unnamedGroup') };
        }),
      );
      return chats.filter((chat) => chat !== null);
    },
    [mode, peopleOnly, t],
  );
  const recent = useMessagingData(read);
  if (!recent) return null;
  if (!recent.length) return empty;
  const chats = recent.filter((c) => !exclude.includes(c.id));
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
