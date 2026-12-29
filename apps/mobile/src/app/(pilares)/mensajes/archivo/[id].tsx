import { Button, IconButton, StatusText, Text } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { MediaView } from '@/features/messaging/MediaView';
import { MessageRoute } from '@/features/messaging/MessageRoute';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { hasBody, isViewOnce, type StoredMessage, type WithBody } from '@/messaging/store';
import { cacheName } from '@/messaging/attachmentFormat';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { shareUri } from '@/shell/shareFile';
import { useFormatDate } from '@/shell/useFormatDate';

type Media = WithBody<'attachment'>;

/** Una foto o un vídeo enviados; lo de una sola vez tiene su propia pantalla. */
const isMedia = (m: StoredMessage): m is Media =>
  hasBody(m, 'attachment') &&
  !isViewOnce(m) &&
  (m.body.attachment.type === 'image' || m.body.attachment.type === 'video');

function Viewer({ runtime, message }: { runtime: MessagingRuntime; message: Media }) {
  const { t } = useTranslation();
  const { id } = message;
  const { attachment } = message.body;
  const sender = usePeerName(message.senderId);
  const when = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const {
    data: uri,
    failed,
    reload,
  } = useResource(
    // Por su id: el mensaje se vuelve a leer con cada aviso y se bajaría otra vez.
    useCallback(async () => {
      const media = await runtime.message(id);
      if (!media || !isMedia(media)) throw new Error('Ya no está');
      return runtime.openAttachment(media.body.attachment);
    }, [runtime, id]),
  );
  const video = attachment.type === 'video';
  const title = t(video ? 'messages.video' : 'messages.photo');
  const share = useAction(async () => {
    if (uri) await shareUri(uri, { name: cacheName(attachment), mime: attachment.mime, title });
  });
  return (
    <Screen
      header={
        <ScreenHeader
          title={message.mine ? title : sender || title}
          leading={<BackButton />}
          actions={
            uri ? (
              <IconButton
                icon="compartir"
                label={t('messages.share')}
                onPress={() => void share.run()}
              />
            ) : undefined
          }
        />
      }
    >
      {uri ? (
        <MediaView
          uri={uri}
          video={video}
          label={title}
          ratio={
            attachment.width && attachment.height ? attachment.width / attachment.height : undefined
          }
        />
      ) : failed ? (
        <>
          <StatusText message={t('messages.openFailed')} />
          <Button label={t('common.retry')} variant="secondary" onPress={() => void reload()} />
        </>
      ) : (
        <Text tone="inkMuted">{t('messages.opening')}</Text>
      )}
      <StatusText message={share.error} />
      <Text variant="bodySm" tone="inkMuted">
        {when(message.sentAt)}
      </Text>
    </Screen>
  );
}

/** Foto o vídeo de un chat a pantalla completa (MSG-09), sin salir de LUMEN. */
export default function Archivo() {
  const { t } = useTranslation();
  return (
    <MessageRoute title={t('messages.photo')} accepts={isMedia}>
      {(runtime, message) => <Viewer runtime={runtime} message={message} />}
    </MessageRoute>
  );
}
