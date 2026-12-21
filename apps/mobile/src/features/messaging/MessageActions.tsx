import { REACTIONS } from '@lumen/contracts';
import { Chip, ListItem, Sheet, space, type IconName } from '@lumen/ui';
import * as Clipboard from 'expo-clipboard';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import type { MessagingRuntime } from '@/messaging/runtime';
import { isViewOnce } from '@/messaging/store';
import type { StoredMessage } from '@/messaging/store';
import { REACTION_KEYS } from './bodyText';

interface Action {
  icon: IconName;
  title: string;
  subtitle?: string;
  run: () => unknown;
}

interface MessageActionsProps {
  runtime: MessagingRuntime;
  message: StoredMessage | null;
  onClose: () => void;
  onReply: (m: StoredMessage) => void;
  onEdit: (m: StoredMessage) => void;
  onForward: (m: StoredMessage) => void;
  onReport: (m: StoredMessage) => void;
}

/** Acciones de un mensaje (m-msg-mensaje-acciones, MSG-10): reaccionar, responder, reenviar, editar y borrar. */
export function MessageActions({
  runtime,
  message,
  onClose,
  onReply,
  onEdit,
  onForward,
  onReport,
}: MessageActionsProps) {
  const { t } = useTranslation();
  if (!message) return null;
  const mine = message.reactions[runtime.accountId];
  const text = message.body.kind === 'text' ? message.body.text : null;
  const shareable = !isViewOnce(message);
  const act = (action: () => unknown) => () => {
    onClose();
    void Promise.resolve(action()).catch(() => undefined);
  };
  const actions: Action[] = [
    { icon: 'responder', title: t('messages.reply'), run: () => onReply(message) },
    ...(shareable
      ? [{ icon: 'enviar' as const, title: t('messages.forward'), run: () => onForward(message) }]
      : []),
    ...(text !== null
      ? [
          {
            icon: 'copiar' as const,
            title: t('messages.copy'),
            run: () => Clipboard.setStringAsync(text),
          },
        ]
      : []),
    ...(runtime.canEdit(message)
      ? [
          {
            icon: 'editar' as const,
            title: t('messages.edit'),
            subtitle: t('messages.editSub'),
            run: () => onEdit(message),
          },
        ]
      : []),
    message.mine
      ? { icon: 'papelera', title: t('messages.deleteAll'), run: () => runtime.remove(message) }
      : { icon: 'alerta', title: t('messages.report'), run: () => onReport(message) },
  ];

  return (
    <Sheet visible title={t('messages.actions')} onClose={onClose}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: space[2] }}
      >
        {REACTIONS.map((emoji) => (
          <Chip
            key={emoji}
            label={`${emoji} ${t(REACTION_KEYS[emoji])}`}
            selected={mine === emoji}
            onPress={act(() => runtime.react(message, mine === emoji ? null : emoji))}
          />
        ))}
      </ScrollView>
      <View>
        {actions.map((a, i) => (
          <ListItem
            key={a.title}
            icon={a.icon}
            title={a.title}
            subtitle={a.subtitle}
            last={i === actions.length - 1}
            onPress={act(a.run)}
          />
        ))}
      </View>
    </Sheet>
  );
}
