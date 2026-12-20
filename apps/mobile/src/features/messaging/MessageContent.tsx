import {
  Button,
  ChatBubble,
  Icon,
  Text,
  radius,
  space,
  useTheme,
  type ColorToken,
} from '@lumen/ui';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { StoredMessage } from '@/messaging/store';
import { useFormatDate } from '@/shell/useFormatDate';
import { formatBytes, REACTION_KEYS, useBodyText } from './bodyText';
import { usePeerName } from './usePeerName';
import { VoiceNote } from './VoiceNote';

type WithBody<K extends StoredMessage['body']['kind']> = StoredMessage & {
  body: Extract<StoredMessage['body'], { kind: K }>;
};
type AttachmentMessage = WithBody<'attachment'>;
type ContactMessage = WithBody<'contact'>;

const hasBody = <K extends StoredMessage['body']['kind']>(
  m: StoredMessage,
  kind: K,
): m is WithBody<K> => m.body.kind === kind;

/** Cita del mensaje al que se responde. */
function Quote({
  runtime,
  quoted,
  tone,
}: {
  runtime: MessagingRuntime;
  quoted: StoredMessage;
  tone: ColorToken;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const bodyText = useBodyText();
  const author = usePeerName(runtime, quoted.peerId);
  return (
    <View
      style={{
        borderLeftWidth: 2,
        borderLeftColor: colors[tone],
        paddingLeft: space[2],
        opacity: 0.8,
      }}
    >
      <Text variant="caption" tone={tone}>
        {quoted.mine ? t('messages.youName') : author}
      </Text>
      <Text variant="bodySm" tone={tone} numberOfLines={2}>
        {bodyText(quoted.body)}
      </Text>
    </View>
  );
}

/** Foto, vídeo o documento: se baja, se descifra y se abre con las apps del móvil. */
function FileRow({
  runtime,
  message,
  tone,
}: {
  runtime: MessagingRuntime;
  message: AttachmentMessage;
  tone: ColorToken;
}) {
  const { t } = useTranslation();
  const bodyText = useBodyText();
  const [failed, setFailed] = useState(false);
  const { attachment } = message.body;
  const label = bodyText({ kind: 'attachment', attachment });
  const open = async () => {
    setFailed(false);
    const uri = await runtime.openAttachment(attachment);
    await Sharing.shareAsync(uri, { mimeType: attachment.mime });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('messages.open', { name: label })}
      onPress={() => void open().catch(() => setFailed(true))}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        paddingVertical: space[1],
      }}
    >
      <Icon name={attachment.type === 'file' ? 'documento' : 'galeria'} tone={tone} />
      <View style={{ flexShrink: 1 }}>
        <Text variant="bodySm" tone={tone} numberOfLines={1}>
          {label}
        </Text>
        <Text variant="caption" tone={tone}>
          {failed ? t('messages.openFailed') : formatBytes(attachment.size)}
        </Text>
      </View>
    </Pressable>
  );
}

/** Tarjeta de un contacto de LUMEN compartido (MSG-36). */
function ContactCard({ message, tone }: { message: ContactMessage; tone: ColorToken }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { contact } = message.body;
  return (
    <View
      style={{
        gap: space[2],
        padding: space[2],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Text variant="caption" tone={tone}>
        {t('messages.contactCard')}
      </Text>
      <Text variant="label" tone={tone}>
        {contact.displayName ?? `@${contact.username}`}
      </Text>
      <Text variant="caption" tone={tone}>{`@${contact.username}`}</Text>
      <Button
        label={t('messages.write')}
        small
        variant="secondary"
        onPress={() =>
          router.push({
            pathname: '/mensajes/[id]',
            params: { id: contact.accountId, modo: message.mode },
          })
        }
      />
    </View>
  );
}

function Reactions({ message }: { message: StoredMessage }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const emojis = Object.values(message.reactions);
  if (!emojis.length) return null;
  const counts = [...new Set(emojis)].map((e) => ({ e, n: emojis.filter((x) => x === e).length }));
  return (
    <View
      accessible
      accessibilityLabel={t('messages.reactions', {
        list: counts.map(({ e, n }) => `${t(REACTION_KEYS[e])} ${n}`).join(', '),
      })}
      style={{
        alignSelf: message.mine ? 'flex-end' : 'flex-start',
        flexDirection: 'row',
        gap: space[1],
        marginTop: -space[2],
        paddingHorizontal: space[2],
        borderRadius: radius.full,
        backgroundColor: colors.surface2,
      }}
    >
      {counts.map(({ e, n }) => (
        <Text key={e} variant="caption">
          {n > 1 ? `${e} ${n}` : e}
        </Text>
      ))}
    </View>
  );
}

interface MessageContentProps {
  runtime: MessagingRuntime;
  message: StoredMessage;
  quoted?: StoredMessage;
  onLongPress?: () => void;
}

/** Un mensaje del chat con su cita, adjunto, marca de reenviado o editado y reacciones (MSG-10). */
export function MessageContent({ runtime, message, quoted, onLongPress }: MessageContentProps) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const bodyText = useBodyText();
  const tone: ColorToken = message.mine ? 'inkInverse' : 'ink';
  const { body } = message;
  const text =
    body.kind === 'text' || body.kind === 'deleted'
      ? bodyText(body)
      : body.kind === 'attachment'
        ? body.caption
        : undefined;
  return (
    <View style={{ gap: space[1] }}>
      <ChatBubble
        text={text}
        time={
          message.editedAt
            ? `${t('messages.edited')} · ${time(message.sentAt)}`
            : time(message.sentAt)
        }
        mine={message.mine}
        label={message.forwarded ? t('messages.forwarded') : undefined}
        onLongPress={body.kind === 'deleted' ? undefined : onLongPress}
      >
        {quoted ? <Quote runtime={runtime} quoted={quoted} tone={tone} /> : null}
        {hasBody(message, 'attachment') ? (
          message.body.attachment.type === 'voice' ? (
            <VoiceNote runtime={runtime} message={message} tone={tone} />
          ) : (
            <FileRow runtime={runtime} message={message} tone={tone} />
          )
        ) : null}
        {hasBody(message, 'contact') ? <ContactCard message={message} tone={tone} /> : null}
      </ChatBubble>
      <Reactions message={message} />
    </View>
  );
}
