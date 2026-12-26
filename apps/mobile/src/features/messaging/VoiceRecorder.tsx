import { Button, IconButton, Text, space, useAnnouncement } from '@lumen/ui';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import type { OutgoingFile } from '@/messaging/runtime';
import { ProgressBar } from '@/shell/ProgressBar';
import { clock } from '@/shell/clock';

/** Las notas de voz tienen un tope, como en las apps de referencia: 15 minutos. */
const MAX_VOICE_MS = 15 * 60_000;
/** Si en este tiempo no ha empezado a grabar, el micrófono no está disponible. */
const START_TIMEOUT_MS = 4000;

function deleteFile(uri: string) {
  const file = new File(uri);
  if (file.exists) file.delete();
}

interface VoiceRecorderProps {
  onCancel: () => void;
  onSend: (file: OutgoingFile) => void;
  /** Tope de la grabación; por defecto, el de las notas de voz. */
  maxMs?: number;
  /** Texto del botón de enviar, si no es «Enviar nota de voz». */
  sendLabel?: string;
}

/** Barra de grabación (m-msg-voz): empieza al abrirse; Cancelar la borra y Enviar la manda. */
export function VoiceRecorder({
  onCancel,
  onSend,
  maxMs = MAX_VOICE_MS,
  sendLabel,
}: VoiceRecorderProps) {
  const { t } = useTranslation();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const { durationMillis, isRecording } = useAudioRecorderState(recorder, 250);
  const [denied, setDenied] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  // En algunos equipos el estado tarda en marcar isRecording aunque la duración ya avance.
  const started = isRecording || durationMillis > 0;

  /** El audio a medias, hasta que se envía o se cancela. */
  const unfinished = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) return active && setDenied(true);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      unfinished.current = recorder.uri;
      if (active) recorder.record({ forDuration: maxMs / 1000 });
    })().catch(() => active && setUnavailable(true));
    return () => {
      active = false;
      // Salir del chat grabando: el móvil vuelve a sonar por el altavoz y el audio no se queda.
      if (!unfinished.current) return;
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      deleteFile(unfinished.current);
    };
  }, [recorder, maxMs]);

  useEffect(() => {
    if (started || denied) return;
    const timer = setTimeout(() => setUnavailable(true), START_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [started, denied]);

  async function stop() {
    if (started) await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    return recorder.uri;
  }

  /** Cierra la barra al momento; el audio se libera después y, si falla, no deja la pantalla atrapada. */
  function cancel() {
    unfinished.current = null;
    onCancel();
    stop()
      .then((uri) => uri && deleteFile(uri))
      .catch(() => undefined);
  }

  async function send() {
    unfinished.current = null;
    const uri = await stop();
    if (uri)
      onSend({ uri, type: 'voice', mime: 'audio/mp4', durationMs: Math.max(1, durationMillis) });
  }

  const state = denied
    ? t('messages.micPermission')
    : unavailable && !started
      ? t('messages.micUnavailable')
      : t('messages.recording');
  useAnnouncement(state);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <IconButton icon="cerrar" label={t('messages.cancel')} onPress={cancel} />
      <View style={{ flex: 1, gap: space[1] }}>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Text variant="bodySm" accessibilityLiveRegion="polite" style={{ flex: 1 }}>
            {state}
          </Text>
          <Text variant="bodySm" tone="inkMuted">
            {clock(durationMillis)}
          </Text>
        </View>
        {denied ? (
          // Una vez negado, el teléfono no vuelve a preguntar: solo se cambia en sus ajustes.
          <Button
            label={t('messages.openSettings')}
            variant="secondary"
            small
            onPress={() => void Linking.openSettings()}
          />
        ) : (
          <ProgressBar value={durationMillis / maxMs} tone="ink" />
        )}
      </View>
      <IconButton
        icon="enviar"
        label={sendLabel ?? t('messages.sendVoice')}
        filled
        disabled={!started}
        onPress={() => void send()}
      />
    </View>
  );
}
