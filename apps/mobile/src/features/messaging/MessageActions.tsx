import { REACTIONS } from '@lumen/contracts';
import { announce, Button, Chip, ListItem, Sheet, Text, space, type IconName } from '@lumen/ui';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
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
  /** No cierra la hoja: la acción sigue en ella (confirmar el borrado). */
  keepOpen?: boolean;
}

interface MessageActionsProps {
  runtime: MessagingRuntime;
  message: StoredMessage | null;
  /** En una solicitud o donde solo escriben los administradores no se responde ni se reacciona. */
  canReply: boolean;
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
  canReply,
  onClose,
  onReply,
  onEdit,
  onForward,
  onReport,
}: MessageActionsProps) {
  const { t } = useTranslation();
  // Borrar para todos no se puede deshacer: se confirma antes.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  if (!message) return null;
  const mine = message.reactions[runtime.accountId];
  const text = message.body.kind === 'text' ? message.body.text : null;
  const shareable = !isViewOnce(message);
  const act = (action: () => unknown) => () => {
    onClose();
    void Promise.resolve(action()).catch(() => undefined);
  };
  const actions: Action[] = [
    ...(canReply
      ? [
          {
            icon: 'responder' as const,
            title: t('messages.reply'),
            run: () => onReply(message),
          },
        ]
      : []),
    ...(shareable
      ? [{ icon: 'enviar' as const, title: t('messages.forward'), run: () => onForward(message) }]
      : []),
    ...(text !== null
      ? [
          {
            icon: 'copiar' as const,
            title: t('messages.copy'),
            run: () => Clipboard.setStringAsync(text).then(() => announce(t('common.copied'))),
          },
        ]
      : []),
    ...(canReply && runtime.canEdit(message)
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
      ? {
          icon: 'papelera',
          title: t('messages.deleteAll'),
          run: () => setConfirmingDelete(true),
          keepOpen: true,
        }
      : { icon: 'alerta', title: t('messages.report'), run: () => onReport(message) },
  ];

  if (confirmingDelete) {
    return (
      <Sheet visible title={t('messages.deleteAllConfirm')} onClose={onClose}>
        <Text tone="inkMuted">{t('messages.deleteAllConfirmText')}</Text>
        <Button
          label={t('messages.deleteAll')}
          variant="danger"
          block
          onPress={act(() => runtime.remove(message))}
        />
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </Sheet>
    );
  }

  return (
    <Sheet visible title={t('messages.actions')} onClose={onClose}>
      {canReply ? (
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
      ) : null}
      <View>
        {actions.map((a, i) => (
          <ListItem
            key={a.title}
            icon={a.icon}
            title={a.title}
            subtitle={a.subtitle}
            last={i === actions.length - 1}
            onPress={a.keepOpen ? () => void a.run() : act(a.run)}
          />
        ))}
      </View>
    </Sheet>
  );
}
