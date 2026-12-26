import { Button, IconButton, Text, space, type ColorToken } from '@lumen/ui';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useCall } from '@/calls/useCall';
import type { StoredMessage } from '@/messaging/store';
import { transcribeOnDevice } from '@/messaging/transcribe';
import { clock } from '@/shell/clock';
import { ProgressBar } from '@/shell/ProgressBar';
import { usePreferences } from '@/state/preferences';
import { useBubbleWidth } from './useBubbleWidth';

const MIN_WIDTH = 200;

interface VoiceNoteProps {
  runtime: MessagingRuntime;
  message: StoredMessage & { body: Extract<StoredMessage['body'], { kind: 'attachment' }> };
  tone: ColorToken;
  /** Aún no se ha enviado: el audio sigue en este móvil. */
  localUri?: string;
}

/**
 * Nota de voz (m-msg-voz, MSG-04): reproducir y transcribir solo en el móvil. Con «Transcribir
 * mensajes de voz» (TRV-10) la transcripción se hace sola al mostrarla.
 */
export function VoiceNote({ runtime, message, tone, localUri }: VoiceNoteProps) {
  const { t, i18n } = useTranslation();
  const { attachment } = message.body;
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const inCall = !!useCall().call;
  useEffect(() => {
    if (inCall) player.pause();
  }, [inCall, player]);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const durationMs = attachment.durationMs ?? status.duration * 1000;

  const minWidth = useBubbleWidth(MIN_WIDTH);
  const local = async () => localUri ?? runtime.openAttachment(attachment);

  async function toggle() {
    if (status.playing) return player.pause();
    // En iOS, reproducir otra cosa le quitaría el audio a la llamada.
    if (inCall) return Alert.alert(t('calls.finishFirst'));
    // También con el interruptor de silencio puesto: se ha pedido oírla.
    await setAudioModeAsync({ playsInSilentMode: true });
    if (!loaded) {
      player.replace({ uri: await local() });
      setLoaded(true);
    } else if (
      status.didJustFinish ||
      (status.duration > 0 && status.currentTime >= status.duration)
    ) {
      // Al acabar se queda al final: volver a escuchar empieza desde el principio.
      await player.seekTo(0);
    }
    player.play();
  }

  async function transcribe() {
    const text = await transcribeOnDevice(await local(), i18n.language);
    if (text) await runtime.saveTranscript(message, text);
    else setNote(t('messages.transcriptUnavailable'));
  }
  const startTranscribing = () => void transcribe().catch(() => setNote(t('messages.openFailed')));

  const autoTranscribe = usePreferences((s) => s.accessibility.autoTranscribe);
  const transcribeOnShow = useEffectEvent(() => {
    if (!message.transcript && !localUri) startTranscribing();
  });
  useEffect(() => {
    if (autoTranscribe) transcribeOnShow();
  }, [autoTranscribe, message.id]);

  return (
    <View style={{ gap: space[1], minWidth }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <IconButton
          icon={status.playing ? 'pausa' : 'reproducir'}
          label={status.playing ? t('messages.pause') : t('messages.play')}
          // Con relleno se ve igual sobre la burbuja clara propia que sobre la oscura del otro.
          filled
          onPress={() => void toggle().catch(() => setNote(t('messages.openFailed')))}
        />
        <View style={{ flex: 1, gap: space[1] }}>
          <ProgressBar
            value={durationMs ? (status.currentTime * 1000) / durationMs : 0}
            tone={tone}
          />
          <Text variant="caption" tone={tone}>
            {status.currentTime > 0
              ? `${clock(status.currentTime * 1000)} / ${clock(durationMs)}`
              : clock(durationMs)}
          </Text>
        </View>
      </View>
      {message.transcript ? (
        <>
          <Text variant="bodySm" tone={tone}>{`«${message.transcript}»`}</Text>
          <Text variant="caption" tone={tone}>
            {t('messages.transcriptNote')}
          </Text>
        </>
      ) : localUri ? null : (
        <Button
          label={t('messages.transcribe')}
          variant="ghost"
          small
          tone={tone}
          onPress={startTranscribing}
        />
      )}
      {note ? (
        <Text variant="caption" tone={tone}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}
