import { IdSchema } from '@lumen/contracts';
import { Badge, Button, StatusText, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Image, View } from 'react-native';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

/** Se abre al entrar, cuenta como vista en cuanto se enseña y se borra al salir. */
function useViewOnce(runtime: MessagingRuntime, id: string) {
  const [state, setState] = useState<{ message: StoredMessage; uri: string } | 'failed' | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // Solo cuenta como vista si se ha llegado a ver: sin conexión no se pierde.
    let seen: StoredMessage | null = null;
    let active = true;
    void (async () => {
      const message = await runtime.message(id);
      if (!message) throw new Error('No existe');
      const uri = await runtime.openViewOnce(message);
      if (!active) return;
      seen = message;
      await runtime.markSeenOnce(message);
      setState({ message, uri });
    })().catch(() => active && setState('failed'));
    return () => {
      active = false;
      if (seen) void runtime.closeViewOnce(seen).catch(() => undefined);
    };
  }, [runtime, id, attempt]);
  const retry = () => {
    setState(null);
    setAttempt((n) => n + 1);
  };
  return { state, retry };
}

const MEDIA_STYLE = { width: '100%', aspectRatio: 3 / 4 } as const;

/** El vídeo se reproduce dentro de la app: nunca se pasa a otras apps. */
function ViewOnceVideo({ uri, label }: { uri: string; label: string }) {
  const player = useVideoPlayer(uri, (p) => p.play());
  return <VideoView player={player} accessibilityLabel={label} style={MEDIA_STYLE} />;
}

function ViewOnce({ runtime, id }: { runtime: MessagingRuntime; id: string }) {
  const { t } = useTranslation();
  usePreventScreenCapture();
  const time = useFormatDate({ timeStyle: 'short' });
  const { state, retry } = useViewOnce(runtime, id);
  const opened = state && state !== 'failed' ? state : null;
  const message = opened?.message;
  const sender = usePeerName(message?.senderId ?? id);
  const type = message?.body.kind === 'attachment' ? message.body.attachment.type : undefined;
  const title = t('messages.viewOnceTitle', { context: type });
  return (
    <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>
      {state === null ? <Text tone="inkMuted">{t('messages.opening')}</Text> : null}
      {state === 'failed' ? (
        <>
          <StatusText message={t('messages.openFailed')} />
          <Button label={t('common.retry')} variant="secondary" onPress={retry} />
        </>
      ) : null}
      {opened && message ? (
        <View style={{ gap: space[3] }}>
          {type === 'video' ? (
            <ViewOnceVideo uri={opened.uri} label={title} />
          ) : (
            <Image
              source={{ uri: opened.uri }}
              accessibilityLabel={title}
              style={MEDIA_STYLE}
              resizeMode="contain"
            />
          )}
          <Text tone="inkMuted">{t('messages.viewOnceGone', { context: type })}</Text>
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <Badge label={t('messages.viewOnce')} />
            <Badge label={t('messages.noCapture')} />
          </View>
          <Text tone="inkMuted">
            {t('messages.sentBy', { name: sender, time: time(message.sentAt), context: type })}
          </Text>
        </View>
      ) : null}
    </Screen>
  );
}

/** Foto o vídeo de una sola vez (m-msg-ver-una-vez, MSG-05): sin capturas y se borra al cerrar. */
export default function VerUnaVez() {
  const { t } = useTranslation();
  const id = IdSchema.safeParse(useLocalSearchParams<{ id?: string }>().id);
  const runtime = useMessaging((s) => s.runtime);
  if (!id.success || !runtime) return <MessagingFallback title={t('messages.viewOnce')} />;
  return <ViewOnce runtime={runtime} id={id.data} />;
}
