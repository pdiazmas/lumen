import { Button, IconButton, Text, radius, space, useTheme, type ColorToken } from '@lumen/ui';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { StoredMessage } from '@/messaging/store';
import { transcribeOnDevice } from '@/messaging/transcribe';

/** Duración en m:ss. */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Barra de progreso fina, como la del diseño (lx-bar). */
export function ProgressBar({ value, tone }: { value: number; tone: ColorToken }) {
  const { colors } = useTheme();
  return (
    <View style={{ height: 3, borderRadius: radius.full, backgroundColor: colors.border }}>
      <View
        style={{
          width: `${Math.min(100, Math.max(0, value * 100))}%`,
          height: 3,
          borderRadius: radius.full,
          backgroundColor: colors[tone],
        }}
      />
    </View>
  );
}

interface VoiceNoteProps {
  runtime: MessagingRuntime;
  message: StoredMessage & { body: Extract<StoredMessage['body'], { kind: 'attachment' }> };
  tone: ColorToken;
}

/** Nota de voz (m-msg-voz, MSG-04): reproducir y transcribir solo en el móvil. */
export function VoiceNote({ runtime, message, tone }: VoiceNoteProps) {
  const { t, i18n } = useTranslation();
  const { attachment } = message.body;
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const durationMs = attachment.durationMs ?? status.duration * 1000;

  const local = () => runtime.openAttachment(attachment);

  async function toggle() {
    if (status.playing) return player.pause();
    if (!loaded) {
      player.replace({ uri: await local() });
      setLoaded(true);
    }
    player.play();
  }

  async function transcribe() {
    const text = await transcribeOnDevice(await local(), i18n.language);
    if (text) await runtime.saveTranscript(message, text);
    else setNote(t('messages.transcriptUnavailable'));
  }

  return (
    <View style={{ gap: space[1], minWidth: 200 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <IconButton
          icon={status.playing ? 'pausa' : 'reproducir'}
          label={status.playing ? t('messages.pause') : t('messages.play')}
          onPress={() => void toggle().catch(() => setNote(t('messages.openFailed')))}
        />
        <View style={{ flex: 1, gap: space[1] }}>
          <ProgressBar
            value={durationMs ? (status.currentTime * 1000) / durationMs : 0}
            tone={tone}
          />
          <Text variant="caption" tone={tone}>
            {clock(durationMs)}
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
      ) : (
        <Button
          label={t('messages.transcribe')}
          variant="ghost"
          small
          onPress={() => void transcribe().catch(() => setNote(t('messages.openFailed')))}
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
