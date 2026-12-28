import { IconButton, onMedia } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import type { useVideoSound } from './sound';

/** Parar un vídeo o seguirlo: el gesto de tocarlo no lo encuentra un lector de pantalla. */
export function PauseButton({
  paused,
  onChange,
}: {
  paused: boolean;
  onChange: (paused: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon={paused ? 'reproducir' : 'pausa'}
      size={20}
      color={onMedia.color}
      label={t(paused ? 'social.play' : 'social.pauseStory')}
      onPress={() => onChange(!paused)}
    />
  );
}

/** Silenciar o activar el sonido de los vídeos. */
export function SoundButton({ sound }: { sound: ReturnType<typeof useVideoSound> }) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon={sound.on ? 'volume' : 'silencio'}
      size={20}
      color={onMedia.color}
      label={t(sound.on ? 'social.mute' : 'social.unmute')}
      onPress={sound.toggle}
    />
  );
}
