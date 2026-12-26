import type { ModeKey } from '@lumen/contracts';
import { IconButton } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useCallback } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { useStartCall } from './useStartCall';

/**
 * Botones de llamada de voz y de vídeo de un chat o un grupo (MSG-17). No salen donde no se puede
 * escribir ni en una solicitud: llamar la aceptaría sin decirlo.
 */
export function CallButtons({ peerId, mode }: { peerId: string; mode: ModeKey }) {
  const { t } = useTranslation();
  const { start, available } = useStartCall();
  const allowed = useMessagingData(
    useCallback((r: MessagingRuntime) => r.canCall(peerId, mode), [peerId, mode]),
  );
  if (!available || !allowed) return null;
  const call = (video: boolean) => () => start(peerId, mode, video);
  return (
    <>
      <IconButton icon="telefono" label={t('calls.voiceCall')} onPress={call(false)} />
      <IconButton icon="video" label={t('calls.videoCall')} onPress={call(true)} />
    </>
  );
}
