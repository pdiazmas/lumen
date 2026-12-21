import type { ModeKey } from '@lumen/contracts';
import { IconButton } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useStartCall } from './useStartCall';

/** Botones de llamada de voz y de vídeo de un chat o un grupo (MSG-17). */
export function CallButtons({ peerId, mode }: { peerId: string; mode: ModeKey }) {
  const { t } = useTranslation();
  const start = useStartCall();
  if (!start.available) return null;
  const call = (video: boolean) =>
    start.busy ? undefined : () => void start.run(peerId, mode, video);
  return (
    <>
      <IconButton icon="telefono" label={t('calls.voiceCall')} onPress={call(false)} />
      <IconButton icon="video" label={t('calls.videoCall')} onPress={call(true)} />
    </>
  );
}
