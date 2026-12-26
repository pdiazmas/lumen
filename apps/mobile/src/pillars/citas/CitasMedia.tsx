import type { DatingProfile } from '@lumen/contracts';
import { Avatar, IconButton, Text, space } from '@lumen/ui';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useTranslation } from 'react-i18next';
import { View, type ImageStyle, type StyleProp } from 'react-native';
import { clock } from '@/shell/clock';
import { AuthedImage } from '@/media/AuthedImage';
import { useAuthedSource } from '@/media/authedSource';
import { ProgressBar } from '@/shell/ProgressBar';
import { citasMediaUrl } from './api';

/** Foto de un perfil de Citas, pedida con la sesión. */
export function CitasPhoto({
  id,
  label,
  style,
}: {
  id: string;
  label?: string;
  style?: StyleProp<ImageStyle>;
}) {
  return <AuthedImage url={citasMediaUrl(id)} label={label} style={style} />;
}

/** Avatar con la primera foto del perfil de Citas. */
export function CitasAvatar({
  profile,
  name,
  large,
  story,
}: {
  profile: DatingProfile;
  name: string;
  large?: boolean;
  story?: boolean;
}) {
  const [photo] = profile.photos;
  return (
    <Avatar
      name={name}
      large={large}
      story={story}
      verified={profile.verified}
      photo={photo ? <CitasPhoto id={photo} style={{ flex: 1 }} /> : null}
    />
  );
}

/** Respuesta de voz (CIT-01): reproducir y pausar, con su duración. */
export function VoiceAnswer({ id, durationMs }: { id: string; durationMs: number }) {
  const { t } = useTranslation();
  const source = useAuthedSource(citasMediaUrl(id));
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  // Al acabar se queda en el final: para oírla otra vez hay que volver al principio.
  const play = async () => {
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration))
      await player.seekTo(0);
    player.play();
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <IconButton
        icon={status.playing ? 'pausa' : 'reproducir'}
        label={
          status.playing ? t('messages.pause') : t('citas.playVoice', { time: clock(durationMs) })
        }
        onPress={() => (status.playing ? player.pause() : void play())}
      />
      <View style={{ flex: 1, gap: space[1] }}>
        <ProgressBar value={durationMs ? (status.currentTime * 1000) / durationMs : 0} tone="ink" />
        <Text variant="caption" tone="inkMuted">
          {clock(durationMs)}
        </Text>
      </View>
    </View>
  );
}
