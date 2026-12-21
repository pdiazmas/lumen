import type { ReactionEmoji } from '@lumen/contracts';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageBody } from '@/messaging/store';

const ATTACHMENT_KEYS = {
  image: 'messages.photo',
  video: 'messages.video',
  voice: 'messages.voice',
  file: 'messages.document',
} as const;

/** Tamaño legible: 2 GB, 3.4 MB, 120 KB. */
export const formatBytes = (bytes: number) => {
  const [unit, size] =
    bytes >= 1024 ** 3 ? ['GB', 1024 ** 3] : bytes >= 1024 ** 2 ? ['MB', 1024 ** 2] : ['KB', 1024];
  const value = bytes / size;
  return `${unit === 'KB' ? Math.max(1, Math.round(value)) : Number(value.toFixed(1))} ${unit}`;
};

export const REACTION_KEYS: Record<ReactionEmoji, string> = {
  '👍': 'messages.reactionLike',
  '❤️': 'messages.reactionLove',
  '😂': 'messages.reactionLaugh',
  '😮': 'messages.reactionWow',
  '🙏': 'messages.reactionThanks',
};

/** Clave del aviso: los temporales tienen una para activarlos y otra para quitarlos. */
export const systemKey = (body: Extract<MessageBody, { kind: 'system' }>) =>
  body.event === 'timer' && !body.timer ? 'timerOff' : body.event;

/** Texto corto de un mensaje: vista previa de la bandeja, citas y lectores de pantalla. */
export function useBodyText() {
  const { t } = useTranslation();
  return useCallback(
    (body: MessageBody): string => {
      switch (body.kind) {
        case 'text':
          return body.text;
        case 'attachment':
          return body.viewOnce
            ? t('messages.viewOnceLabel', { type: t(ATTACHMENT_KEYS[body.attachment.type]) })
            : (body.caption ?? body.attachment.name ?? t(ATTACHMENT_KEYS[body.attachment.type]));
        case 'opened':
          return `${t(ATTACHMENT_KEYS[body.type])} · ${t('messages.opened')}`;
        case 'contact':
          return body.contact.displayName ?? `@${body.contact.username}`;
        case 'poll':
          return `📊 ${body.poll.question}`;
        case 'event':
          return `📅 ${body.event.title}`;
        case 'deleted':
          return t('messages.deleted');
        case 'system':
          return t(`messages.groupShort.${systemKey(body)}`);
      }
    },
    [t],
  );
}
