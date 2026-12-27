import type { ReactionEmoji } from '@lumen/contracts';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { hiddenKind } from '@/messaging/hiddenKind';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { MessageBody, StoredMessage } from '@/messaging/store';

const ATTACHMENT_KEYS = {
  image: 'messages.photo',
  video: 'messages.video',
  voice: 'messages.voice',
  file: 'messages.document',
} as const;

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

/** Sin los caracteres que dan la vuelta al texto: con ellos «…fdp.exe» se leía «…exe.pdf» (ADJ2-16). */
const plainName = (name?: string) =>
  name?.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '');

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
            : (body.caption ??
                plainName(body.attachment.name) ??
                t(ATTACHMENT_KEYS[body.attachment.type]));
        case 'opened':
          return `${t(ATTACHMENT_KEYS[body.type])} · ${t('messages.opened', { context: body.type })}`;
        case 'contact':
          return t('messages.contactPreview', {
            name: body.contact.displayName ?? `@${body.contact.username}`,
          });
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

/** El texto corto de un mensaje donde no se puede tocar para verlo: si parece ofensivo, lo dice (CIT-21). */
export function useShownText(runtime: MessagingRuntime | null) {
  const { t } = useTranslation();
  const bodyText = useBodyText();
  return useCallback(
    (message: StoredMessage) =>
      runtime && hiddenKind(runtime.rules(message.mode), message) === 'offensive'
        ? t('messages.hiddenOffensive')
        : bodyText(message.body),
    [runtime, t, bodyText],
  );
}
