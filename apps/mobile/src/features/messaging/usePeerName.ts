import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

/** Nombre visible de una conversación: el del grupo o el del contacto (nombre o @usuario). */
export function usePeerName(peerId: string): string {
  const read = useCallback((r: MessagingRuntime) => r.displayName(peerId), [peerId]);
  const { t } = useTranslation();
  const name = useMessagingData(read);
  // Solo un grupo puede no tener nombre: una persona siempre tiene al menos su @usuario.
  return name === '' ? t('messages.unnamedGroup') : (name ?? '');
}
