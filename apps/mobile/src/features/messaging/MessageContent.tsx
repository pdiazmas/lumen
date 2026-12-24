import { FREQUENTLY_FORWARDED } from '@lumen/contracts';
import {
  Button,
  ChatBubble,
  Icon,
  Text,
  radius,
  size,
  space,
  useTheme,
  type ColorToken,
} from '@lumen/ui';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { memo, useCallback, useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, View } from 'react-native';
import { isOffensive } from '@/messaging/offensive';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { isViewOnce } from '@/messaging/store';
import { hasBody, type StoredMessage, type WithBody } from '@/messaging/store';
import { useFormatBytes } from '@/shell/useFormatBytes';
import { useFormatDate } from '@/shell/useFormatDate';
import { REACTION_KEYS, useBodyText } from './bodyText';
import { useBubbleWidth } from './useBubbleWidth';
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

/** Cita de un mensaje que no está entre los que se han cargado. */
function OlderQuote({ id, tone }: { id: string; tone: ColorToken }) {
  const read = useCallback((r: MessagingRuntime) => r.message(id), [id]);
  const quoted = useMessagingData(read);
  return quoted ? <Quote quoted={quoted} tone={tone} /> : null;
}

const PREVIEW_WIDTH = 240;
/** Una foto muy alta se recorta: si no, llenaba ella sola la pantalla. */
const MIN_RATIO = 0.75;
const MAX_RATIO = 2;

/** La foto ya descifrada en este móvil; null mientras se baja y `failed` si no se puede. */
function usePhoto(runtime: MessagingRuntime, message: AttachmentMessage, localUri?: string) {
  const { attachment } = message.body;
  const [state, setState] = useState<{ uri: string | null; failed: boolean }>({
    uri: localUri ?? null,
    failed: false,
  });
  const isImage = attachment.type === 'image';
  // Depende del id y no del objeto: cada lectura del chat trae uno nuevo, y una foto caducada se
  // volvía a pedir con cada mensaje (PERF-07).
  const { id } = attachment;
  const load = useEffectEvent(() => runtime.openAttachment(attachment));
  useEffect(() => {
    if (!isImage || localUri) return;
    let active = true;
    load()
      .then((uri) => active && setState({ uri, failed: false }))
      .catch(() => active && setState({ uri: null, failed: true }));
    return () => {
      active = false;
    };
  }, [id, isImage, localUri]);
  return state;
}

/** Foto descifrada dentro de la burbuja, con su proporción. */
function PhotoPreview({
  uri,
  attachment,
}: {
  uri: string;
  attachment: AttachmentMessage['body']['attachment'];
}) {
  const width = useBubbleWidth(PREVIEW_WIDTH);
  const ratio = attachment.width && attachment.height ? attachment.width / attachment.height : 1;
  return (
    <Image
      source={{ uri }}
      accessibilityIgnoresInvertColors
      style={{
        width,
        height: width / Math.max(MIN_RATIO, Math.min(MAX_RATIO, ratio)),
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
  localUri,
  onLongPress,
}: {
  runtime: MessagingRuntime;
  message: AttachmentMessage;
  tone: ColorToken;
  /** Aún no se ha enviado: el archivo sigue en este móvil. */
  localUri?: string;
  onLongPress?: () => void;
}) {
  const { t } = useTranslation();
  const formatBytes = useFormatBytes();
  const photo = usePhoto(runtime, message, localUri);
  const bodyText = useBodyText();
  const [failed, setFailed] = useState(false);
  const { attachment } = message.body;
  const label = bodyText({ kind: 'attachment', attachment });
  const open = async () => {
    setFailed(false);
    const uri = localUri ?? (await runtime.openAttachment(attachment));
    await Sharing.shareAsync(uri, { mimeType: attachment.mime, dialogTitle: label });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('messages.open', { name: label })}
      onPress={() => void open().catch(() => setFailed(true))}
      // Sin esto, mantener pulsada una foto la abría en vez de enseñar las acciones.
      onLongPress={onLongPress}
      style={{
        gap: space[2],
        minHeight: size.touch,
        justifyContent: 'center',
        paddingVertical: space[1],
      }}
    >
      {photo.uri ? <PhotoPreview uri={photo.uri} attachment={attachment} /> : null}
      {/* Con la foto a la vista, su nombre y su tamaño sobran; vuelven si algo falla. */}
      {photo.uri && !failed ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Icon name={attachment.type === 'file' ? 'documento' : 'galeria'} tone={tone} />
          <View style={{ flexShrink: 1 }}>
            <Text variant="bodySm" tone={tone} numberOfLines={1}>
              {label}
            </Text>
            <Text variant="caption" tone={tone}>
              {failed || photo.failed
                ? t('messages.openFailed')
                : attachment.size
                  ? formatBytes(attachment.size)
                  : null}
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

/** Foto o vídeo de una sola vez (MSG-05): se abre a pantalla completa y luego se borra. */
function ViewOnceRow({
  message,
  tone,
  onLongPress,
}: {
  message: StoredMessage;
  tone: ColorToken;
  onLongPress?: () => void;
}) {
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
      onLongPress={onLongPress}
      style={{ minHeight: size.touch, justifyContent: 'center' }}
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
        tone={tone}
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
  /** Quién lo escribió; en un grupo, con su etiqueta: «Aina · Organiza». */
  author?: string;
  /** Escribe el autor encima: en un grupo, en el primero de sus mensajes seguidos. */
  showAuthor?: boolean;
  quoted?: StoredMessage;
  /** Aún no ha salido, o el servidor lo ha rechazado. */
  status?: 'pending' | 'failed';
  /** Archivo de un mensaje que no se ha enviado todavía. */
  localUri?: string;
  onActions?: (message: StoredMessage) => void;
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
        minHeight: size.touch,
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
export const MessageContent = memo(function MessageContent({
  runtime,
  message,
  author,
  showAuthor,
  quoted,
  status,
  localUri,
  onActions,
}: MessageContentProps) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const bodyText = useBodyText();
  const tone: ColorToken = message.mine ? 'inkInverse' : 'ink';
  const { body } = message;
  const hidden = useHidden(runtime, message);
  if (body.kind === 'system') return <SystemNotice body={body} />;
  const act = body.kind === 'deleted' || !onActions ? undefined : () => onActions(message);
  const forwarded = message.forwarded
    ? t(message.forwarded >= FREQUENTLY_FORWARDED ? 'messages.forwardedMany' : 'messages.forwarded')
    : undefined;
  const label = [showAuthor ? author : undefined, forwarded].filter(Boolean).join(' · ');
  const viewOnce = isViewOnce(message);
  const text = hidden.kind
    ? undefined
    : body.kind === 'text' || body.kind === 'deleted'
      ? bodyText(body)
      : body.kind === 'attachment' && !viewOnce
        ? body.caption
        : undefined;
  const line = status
    ? [t(status === 'failed' ? 'messages.pendingFailed' : 'messages.pending')]
    : [
        message.editedAt ? t('messages.edited') : undefined,
        time(message.sentAt),
        message.readAt ? t('messages.readStatus') : undefined,
      ];
  return (
    <View style={{ gap: space[1] }}>
      <ChatBubble
        text={text}
        time={line.filter(Boolean).join(' · ')}
        status={status}
        spoken={hidden.kind || text === bodyText(body) ? undefined : bodyText(body)}
        mine={message.mine}
        speaker={message.mine ? t('messages.youName') : author || t('messages.message')}
        actionsLabel={t('messages.moreActions')}
        deleted={body.kind === 'deleted'}
        label={label || undefined}
        onPress={status === 'failed' ? act : undefined}
        onLongPress={act}
      >
        {body.kind === 'deleted' || !message.replyTo ? null : quoted ? (
          <Quote quoted={quoted} tone={tone} />
        ) : (
          <OlderQuote id={message.replyTo} tone={tone} />
        )}
        {hidden.kind ? (
          <HiddenRow
            label={t(hidden.kind === 'media' ? 'messages.hiddenMedia' : 'messages.hiddenOffensive')}
            tone={tone}
            onReveal={hidden.reveal}
            onLongPress={act}
          />
        ) : null}
        {viewOnce ? <ViewOnceRow message={message} tone={tone} onLongPress={act} /> : null}
        {hasBody(message, 'attachment') && !viewOnce && !hidden.kind ? (
          message.body.attachment.type === 'voice' ? (
            <VoiceNote runtime={runtime} message={message} tone={tone} localUri={localUri} />
          ) : (
            <FileRow
              runtime={runtime}
              message={message}
              tone={tone}
              localUri={localUri}
              onLongPress={act}
            />
          )
        ) : null}
        {hasBody(message, 'contact') ? <ContactCard message={message} tone={tone} /> : null}
        {hasBody(message, 'poll') ? (
          <PollCard
            runtime={runtime}
            message={message}
            tone={tone}
            disabled={!!status}
            onLongPress={act}
          />
        ) : null}
        {hasBody(message, 'event') ? (
          <EventCard message={message} tone={tone} disabled={!!status} onLongPress={act} />
        ) : null}
      </ChatBubble>
      <Reactions message={message} />
    </View>
  );
});
