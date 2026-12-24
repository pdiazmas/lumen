import { FREQUENTLY_FORWARDED } from '@lumen/contracts';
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
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, View } from 'react-native';
import { isOffensive } from '@/messaging/offensive';
import type { MessagingRuntime } from '@/messaging/runtime';
import { isViewOnce } from '@/messaging/store';
import { hasBody, type StoredMessage, type WithBody } from '@/messaging/store';
import { useFormatDate } from '@/shell/useFormatDate';
import { formatBytes, REACTION_KEYS, useBodyText } from './bodyText';
import { usePeerName } from './usePeerName';
import { EventCard, PollCard, SystemNotice } from './RichContent';
import { VoiceNote } from './VoiceNote';

type AttachmentMessage = WithBody<'attachment'>;
type ContactMessage = WithBody<'contact'>;

/** Cita del mensaje al que se responde. */
function Quote({ quoted, tone }: { quoted: StoredMessage; tone: ColorToken }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const bodyText = useBodyText();
  const author = usePeerName(quoted.senderId);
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

const PREVIEW_WIDTH = 240;

/** Foto descifrada dentro de la burbuja, con su proporción. Si no se puede bajar, queda la fila. */
function PhotoPreview({
  runtime,
  message,
}: {
  runtime: MessagingRuntime;
  message: AttachmentMessage;
}) {
  const { attachment } = message.body;
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    runtime
      .openAttachment(attachment)
      .then((u) => active && setUri(u))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [runtime, attachment]);
  if (!uri) return null;
  const ratio = attachment.width && attachment.height ? attachment.width / attachment.height : 1;
  return (
    <Image
      source={{ uri }}
      accessibilityIgnoresInvertColors
      style={{
        width: PREVIEW_WIDTH,
        height: PREVIEW_WIDTH / Math.max(0.5, Math.min(2, ratio)),
        borderRadius: radius.md,
      }}
    />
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
    await Sharing.shareAsync(uri, { mimeType: attachment.mime, dialogTitle: label });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('messages.open', { name: label })}
      onPress={() => void open().catch(() => setFailed(true))}
      style={{ gap: space[2], paddingVertical: space[1] }}
    >
      {attachment.type === 'image' ? <PhotoPreview runtime={runtime} message={message} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name={attachment.type === 'file' ? 'documento' : 'galeria'} tone={tone} />
        <View style={{ flexShrink: 1 }}>
          <Text variant="bodySm" tone={tone} numberOfLines={1}>
            {label}
          </Text>
          <Text variant="caption" tone={tone}>
            {failed ? t('messages.openFailed') : formatBytes(attachment.size)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

/** Foto o vídeo de una sola vez (MSG-05): se abre a pantalla completa y luego se borra. */
function ViewOnceRow({ message, tone }: { message: StoredMessage; tone: ColorToken }) {
  const { t } = useTranslation();
  const label = useBodyText()(message.body);
  const openable = !message.mine && message.body.kind === 'attachment';
  const row = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <Icon name={openable ? 'ver' : 'ocultar'} tone={tone} />
      <Text variant="bodySm" tone={tone}>
        {label}
      </Text>
    </View>
  );
  if (!openable) return row;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('messages.open', { name: label })}
      onPress={() =>
        router.push({ pathname: '/mensajes/una-vez/[id]', params: { id: message.id } })
      }
      style={{ paddingVertical: space[1] }}
    >
      {row}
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
  /** En un grupo, quién lo escribió y su etiqueta: «Aina · Organiza». */
  author?: string;
  quoted?: StoredMessage;
  onLongPress?: () => void;
}

/** Contenido oculto por las reglas del modo: se ve al tocarlo y se denuncia manteniéndolo pulsado. */
function HiddenRow({
  label,
  tone,
  onReveal,
  onLongPress,
}: {
  label: string;
  tone: ColorToken;
  onReveal: () => void;
  onLongPress?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('messages.hiddenHint')}
      onPress={onReveal}
      onLongPress={onLongPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        paddingVertical: space[1],
      }}
    >
      <Icon name="ocultar" tone={tone} />
      <Text variant="bodySm" tone={tone} style={{ flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Lo que las reglas del modo ocultan de un mensaje recibido: textos que parecen ofensivos (CIT-21)
 * y fotos o vídeos (CIT-22), hasta que se tocan.
 */
function useHidden(runtime: MessagingRuntime, message: StoredMessage) {
  const [revealed, setRevealed] = useState(false);
  const rules = runtime.rules(message.mode);
  const { body } = message;
  if (revealed || message.mine) return { kind: null, reveal: () => undefined };
  const reveal = () => setRevealed(true);
  if (rules.screenOffensive && body.kind === 'text' && isOffensive(body.text)) {
    return { kind: 'offensive' as const, reveal };
  }
  const media = body.kind === 'attachment' && ['image', 'video'].includes(body.attachment.type);
  return { kind: rules.hideMedia && media ? ('media' as const) : null, reveal };
}

/** Un mensaje del chat con su cita, adjunto, marca de reenviado o editado y reacciones (MSG-10). */
export function MessageContent({
  runtime,
  message,
  author,
  quoted,
  onLongPress,
}: MessageContentProps) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const bodyText = useBodyText();
  const tone: ColorToken = message.mine ? 'inkInverse' : 'ink';
  const { body } = message;
  const hidden = useHidden(runtime, message);
  if (body.kind === 'system') return <SystemNotice body={body} />;
  const forwarded = message.forwarded
    ? t(message.forwarded >= FREQUENTLY_FORWARDED ? 'messages.forwardedMany' : 'messages.forwarded')
    : undefined;
  const label = [author, forwarded].filter(Boolean).join(' · ');
  const viewOnce = isViewOnce(message);
  const text = hidden.kind
    ? undefined
    : body.kind === 'text' || body.kind === 'deleted'
      ? bodyText(body)
      : body.kind === 'attachment' && !viewOnce
        ? body.caption
        : undefined;
  const status = [
    message.editedAt ? t('messages.edited') : undefined,
    time(message.sentAt),
    message.readAt ? t('messages.readStatus') : undefined,
  ];
  return (
    <View style={{ gap: space[1] }}>
      <ChatBubble
        text={text}
        time={status.filter(Boolean).join(' · ')}
        mine={message.mine}
        speaker={message.mine ? t('messages.youName') : (author ?? t('messages.message'))}
        actionsLabel={t('messages.moreActions')}
        deleted={body.kind === 'deleted'}
        label={label || undefined}
        onLongPress={body.kind === 'deleted' ? undefined : onLongPress}
      >
        {quoted && body.kind !== 'deleted' ? <Quote quoted={quoted} tone={tone} /> : null}
        {hidden.kind ? (
          <HiddenRow
            label={t(hidden.kind === 'media' ? 'messages.hiddenMedia' : 'messages.hiddenOffensive')}
            tone={tone}
            onReveal={hidden.reveal}
            onLongPress={onLongPress}
          />
        ) : null}
        {viewOnce ? <ViewOnceRow message={message} tone={tone} /> : null}
        {hasBody(message, 'attachment') && !viewOnce && !hidden.kind ? (
          message.body.attachment.type === 'voice' ? (
            <VoiceNote runtime={runtime} message={message} tone={tone} />
          ) : (
            <FileRow runtime={runtime} message={message} tone={tone} />
          )
        ) : null}
        {hasBody(message, 'contact') ? <ContactCard message={message} tone={tone} /> : null}
        {hasBody(message, 'poll') ? (
          <PollCard runtime={runtime} message={message} tone={tone} />
        ) : null}
        {hasBody(message, 'event') ? <EventCard message={message} tone={tone} /> : null}
      </ChatBubble>
      <Reactions message={message} />
    </View>
  );
}
